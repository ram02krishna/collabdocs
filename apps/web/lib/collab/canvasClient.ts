import * as decoding from 'lib0/decoding';
import { bindingTarget, resolveConnectors } from '@/lib/canvas/connectors';
import * as encoding from 'lib0/encoding';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  CanvasDoc,
  type CanvasOp,
  type CanvasRegisterMap,
  type CanvasShape,
  type CanvasShapeInit,
  type CanvasShapePatch,
  generateKeyBetween,
  generateNKeysBetween,
} from '@collabdocs/crdt';
import {
  WS_CLOSE_CODE,
  WS_MESSAGE_TYPE,
  wsControlEventSchema,
  type WsControlEvent,
} from '@collabdocs/shared';
import { api, ApiClientError } from '../api';
import { colorForUserId, computeReconnectDelayMs, type CollabStatus } from './provider';

export interface CanvasPresenceUser {
  clientId: number;
  id: string;
  name: string;
  color: string;
  /** Pointer position in canvas (world) coordinates. */
  cursor?: { x: number; y: number } | null;
  /** Ids of the shapes this collaborator currently has selected. */
  selection?: string[];
  /** Id of the laser stroke being drawn, if any. */
  laser?: number | null;
}

/** A shape to create. The client assigns the id (unless given) and a z-index above everything. */
export type ShapeSpec = (Omit<CanvasShapeInit, 'id' | 'zIndex'> & { id?: string }) & {
  sourceId?: string;
};

/** Smaller than the gateway's 2000-op frame limit, so big templates never get dropped. */
const OPS_PER_FRAME = 1200;

export function newShapeId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `shape-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export type ReorderMode = 'front' | 'back' | 'forward' | 'backward';

type CanvasEvents = {
  shapes: (shapes: CanvasShape[]) => void;
  status: (status: CollabStatus) => void;
  awareness: (users: CanvasPresenceUser[]) => void;
  control: (event: WsControlEvent) => void;
  closed: (info: { code: number; reason: string }) => void;
};

export class CanvasCollabClient {
  public readonly canvasDoc: CanvasDoc;
  public readonly awareness: Awareness;
  private readonly ydocForAwareness = new Y.Doc();
  private readonly listeners = new Map<keyof CanvasEvents, Set<(...args: never[]) => void>>();

  private ws: WebSocket | null = null;
  private statusValue: CollabStatus = 'offline';
  private shouldReconnect = false;
  private destroyed = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectRunId = 0;

  constructor(
    public readonly docId: string,
    public readonly user: { id: string; name: string },
  ) {
    // Unique per session: the same user in two tabs/devices must not share a Lamport clientId,
    // otherwise concurrent edits tie on (counter, clientId) and the tabs diverge permanently.
    const sessionSuffix =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    this.canvasDoc = new CanvasDoc(`${user.id}:${sessionSuffix}`);
    this.awareness = new Awareness(this.ydocForAwareness);
    this.awareness.setLocalStateField('user', {
      id: user.id,
      name: user.name,
      color: colorForUserId(user.id),
    });

    // Hydrate cached LWW registers from localStorage for offline resilience
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem(`collabdocs-canvas-${docId}`);
        if (raw) {
          const parsed = JSON.parse(raw) as CanvasRegisterMap;
          this.canvasDoc.mergeSnapshot(parsed);
        }
      } catch {
        // Ignore corrupt cache entries
      }
    }

    this.awareness.on(
      'update',
      (changed: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        this.emitPresence();
        if (origin === this) return;
        const clients = [...changed.added, ...changed.updated, ...changed.removed];
        if (clients.length === 0 || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.AWARENESS);
        encoding.writeVarUint8Array(encoder, encodeAwarenessUpdate(this.awareness, clients));
        this.ws.send(encoding.toUint8Array(encoder));
      },
    );
  }

  on<K extends keyof CanvasEvents>(event: K, fn: CanvasEvents[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as (...args: never[]) => void);
    return () => set?.delete(fn as (...args: never[]) => void);
  }

  private emit<K extends keyof CanvasEvents>(event: K, ...args: Parameters<CanvasEvents[K]>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      (fn as unknown as (...a: Parameters<CanvasEvents[K]>) => void)(...args);
    }
  }

  private setStatus(next: CollabStatus): void {
    if (this.statusValue === next) return;
    this.statusValue = next;
    this.emit('status', next);
  }

  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  /** Coalesces cache writes: dragging emits ops every frame and serialising the whole doc is costly. */
  private persistLocalCache(): void {
    if (typeof window === 'undefined' || this.persistTimer !== null) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.writeLocalCache();
    }, 400);
  }

  private writeLocalCache(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        `collabdocs-canvas-${this.docId}`,
        JSON.stringify(this.canvasDoc.exportSnapshot()),
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  private emitPresence(): void {
    const users: CanvasPresenceUser[] = [];
    for (const [clientId, state] of this.awareness.getStates().entries()) {
      const typed = state as {
        user?: { id?: string; name?: string; color?: string };
        pointer?: { x: number; y: number } | null;
        selection?: unknown;
        laser?: unknown;
      };
      if (!typed.user?.name) continue;
      users.push({
        clientId,
        id: typed.user.id ?? String(clientId),
        name: typed.user.name,
        color: typed.user.color ?? colorForUserId(typed.user.id ?? String(clientId)),
        cursor: typed.pointer ?? null,
        laser: typeof typed.laser === 'number' ? typed.laser : null,
        selection: Array.isArray(typed.selection)
          ? typed.selection.filter((id): id is string => typeof id === 'string').slice(0, 200)
          : [],
      });
    }
    this.emit('awareness', users);
  }

  getShapes(): CanvasShape[] {
    return resolveConnectors(this.canvasDoc.getShapes());
  }

  setPointer(point: { x: number; y: number } | null): void {
    this.awareness.setLocalStateField('pointer', point);
  }

  setLaser(stroke: number | null): void {
    this.awareness.setLocalStateField('laser', stroke);
  }

  setSelection(ids: string[]): void {
    this.awareness.setLocalStateField('selection', ids.slice(0, 200));
  }

  private sendOps(ops: CanvasOp[]): void {
    if (ops.length === 0) return;
    this.persistLocalCache();
    this.emit('shapes', this.getShapes());

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    for (let i = 0; i < ops.length; i += OPS_PER_FRAME) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.CANVAS);
      encoding.writeVarString(
        encoder,
        JSON.stringify({ type: 'ops', ops: ops.slice(i, i + OPS_PER_FRAME) }),
      );
      this.ws.send(encoding.toUint8Array(encoder));
    }
  }

  get connected(): boolean {
    return this.statusValue === 'synced';
  }

  /** Creates shapes stacked above everything else, as one atomic batch. */
  createShapes(specs: ShapeSpec[]): CanvasShape[] {
    if (specs.length === 0) return [];
    const existing = this.canvasDoc.getShapes();
    const lastZ = existing.length > 0 ? existing[existing.length - 1]!.zIndex : null;
    const keys = generateNKeysBetween(lastZ, null, specs.length);
    const ops: CanvasOp[] = [];
    const ids: string[] = [];
    const newIds = specs.map((spec) => spec.id ?? newShapeId());
    const copies = new Map(specs.map((spec, i) => [spec.sourceId, newIds[i]!]));
    // A copied arrow follows the copied element; if that wasn't copied, the end is left free.
    const remap = (binding = '') => {
      const [target, side] = binding.split('|');
      const next = copies.get(target!);
      return next ? `${next}|${side}` : '';
    };
    const groups = new Map<string, string>();
    specs.forEach(({ sourceId, ...spec }, i) => {
      const id = newIds[i]!;
      if (spec.groupId) {
        if (!groups.has(spec.groupId)) groups.set(spec.groupId, newShapeId());
        spec.groupId = groups.get(spec.groupId)!;
      }
      if (sourceId) {
        spec.startBinding = remap(spec.startBinding);
        spec.endBinding = remap(spec.endBinding);
      }
      ids.push(id);
      ops.push(...this.canvasDoc.createShape({ ...spec, id, zIndex: keys[i]! }));
    });
    this.sendOps(ops);
    const wanted = new Set(ids);
    return this.canvasDoc.getShapes().filter((sh) => wanted.has(sh.id));
  }

  updateShape(shapeId: string, patch: CanvasShapePatch): void {
    this.sendOps(this.canvasDoc.updateShape(shapeId, patch));
  }

  /** Applies several patches in one frame (multi-select moves, align, style changes). */
  updateShapes(items: Array<{ id: string; patch: CanvasShapePatch }>): void {
    const ops: CanvasOp[] = [];
    for (const { id, patch } of items) ops.push(...this.canvasDoc.updateShape(id, patch));
    this.sendOps(ops);
  }

  /** Freezes arrows bound to elements about to be deleted where they are now. */
  private detachFrom(ids: string[]): void {
    const gone = new Set(ids);
    const items = this.getShapes().flatMap((s) => {
      const start = gone.has(bindingTarget(s.startBinding));
      const end = gone.has(bindingTarget(s.endBinding));
      if (gone.has(s.id) || (!start && !end)) return [];
      const { x, y, width, height, points } = s;
      const patch: CanvasShapePatch = { x, y, width, height, points };
      if (start) patch.startBinding = '';
      if (end) patch.endBinding = '';
      return [{ id: s.id, patch }];
    });
    if (items.length > 0) this.updateShapes(items);
  }

  deleteShape(shapeId: string): void {
    this.detachFrom([shapeId]);
    this.sendOps(this.canvasDoc.deleteShape(shapeId));
  }

  deleteShapes(ids: string[]): void {
    this.detachFrom(ids);
    const ops: CanvasOp[] = [];
    for (const id of ids) ops.push(...this.canvasDoc.deleteShape(id));
    this.sendOps(ops);
  }

  restoreShapes(ids: string[]): void {
    const ops: CanvasOp[] = [];
    for (const id of ids) ops.push(...this.canvasDoc.restoreShape(id));
    this.sendOps(ops);
  }

  /**
   * Re-stacks shapes. `order` lists shape ids from bottom to top; only shapes whose key no
   * longer sorts correctly receive a new fractional index, so most reorders touch one register.
   */
  applyOrder(order: string[]): void {
    const byId = new Map(this.canvasDoc.getShapes().map((sh) => [sh.id, sh]));
    const list = order.map((id) => byId.get(id)).filter((sh): sh is CanvasShape => Boolean(sh));
    const ops: CanvasOp[] = [];
    let prev: string | null = null;
    for (let i = 0; i < list.length; i += 1) {
      const sh = list[i]!;
      if (prev === null || sh.zIndex > prev) {
        prev = sh.zIndex;
        continue;
      }
      let next: string | null = null;
      for (let j = i + 1; j < list.length; j += 1) {
        if (list[j]!.zIndex > prev) {
          next = list[j]!.zIndex;
          break;
        }
      }
      const key = generateKeyBetween(prev, next);
      ops.push(...this.canvasDoc.updateShape(sh.id, { zIndex: key }));
      prev = key;
    }
    this.sendOps(ops);
  }

  reorder(ids: string[], mode: ReorderMode): void {
    const all = this.canvasDoc.getShapes().map((sh) => sh.id);
    const picked = new Set(ids);
    let next = [...all];
    if (mode === 'front') {
      next = [...all.filter((id) => !picked.has(id)), ...all.filter((id) => picked.has(id))];
    } else if (mode === 'back') {
      next = [...all.filter((id) => picked.has(id)), ...all.filter((id) => !picked.has(id))];
    } else if (mode === 'forward') {
      for (let i = next.length - 2; i >= 0; i -= 1) {
        if (picked.has(next[i]!) && !picked.has(next[i + 1]!)) {
          [next[i], next[i + 1]] = [next[i + 1]!, next[i]!];
        }
      }
    } else {
      for (let i = 1; i < next.length; i += 1) {
        if (picked.has(next[i]!) && !picked.has(next[i - 1]!)) {
          [next[i], next[i - 1]] = [next[i - 1]!, next[i]!];
        }
      }
    }
    this.applyOrder(next);
  }

  /** Moves one shape to `index` (0 = bottom of the stack). Used by layer drag-and-drop. */
  moveToIndex(id: string, index: number): void {
    const all = this.canvasDoc.getShapes().map((sh) => sh.id);
    const from = all.indexOf(id);
    if (from === -1) return;
    all.splice(from, 1);
    all.splice(Math.max(0, Math.min(all.length, index)), 0, id);
    this.applyOrder(all);
  }

  connect(): void {
    if (this.destroyed) return;
    this.shouldReconnect = true;
    void this.openConnection();
  }

  /** Reversible (unlike destroy): stops reconnecting and closes the socket; connect() resumes. */
  disconnect(): void {
    this.shouldReconnect = false;
    this.connectRunId += 1;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Canvas disconnected');
      } catch {
        // already closing
      }
      this.ws = null;
    }
    this.setStatus('offline');
  }

  private async openConnection(): Promise<void> {
    if (!this.shouldReconnect || this.destroyed) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const runId = ++this.connectRunId;
    this.setStatus('connecting');

    let ticketUrl: string;
    try {
      const res = await api.mintWsTicket(this.docId);
      ticketUrl = res.url;
    } catch (err) {
      if (runId !== this.connectRunId || !this.shouldReconnect || this.destroyed) return;
      this.setStatus('offline');
      // Auth/permission/not-found errors will not heal by retrying.
      if (err instanceof ApiClientError && [401, 403, 404].includes(err.status)) {
        this.shouldReconnect = false;
        this.emit('closed', {
          code: err.status === 404 ? WS_CLOSE_CODE.NOT_FOUND : WS_CLOSE_CODE.FORBIDDEN,
          reason: err.message,
        });
        return;
      }
      this.scheduleReconnect();
      return;
    }
    if (runId !== this.connectRunId || !this.shouldReconnect || this.destroyed) return;

    const ws = new WebSocket(ticketUrl);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.setStatus('synced');

      // Request authoritative canvas state + push any local offline LWW ops
      const reqEnc = encoding.createEncoder();
      encoding.writeVarUint(reqEnc, WS_MESSAGE_TYPE.CANVAS);
      encoding.writeVarString(reqEnc, JSON.stringify({ type: 'sync_req' }));
      ws.send(encoding.toUint8Array(reqEnc));

      const localOps = this.canvasDoc.getAllOps();
      for (let i = 0; i < localOps.length; i += OPS_PER_FRAME) {
        const pushEnc = encoding.createEncoder();
        encoding.writeVarUint(pushEnc, WS_MESSAGE_TYPE.CANVAS);
        encoding.writeVarString(
          pushEnc,
          JSON.stringify({ type: 'ops', ops: localOps.slice(i, i + OPS_PER_FRAME) }),
        );
        ws.send(encoding.toUint8Array(pushEnc));
      }

      const awEnc = encoding.createEncoder();
      encoding.writeVarUint(awEnc, WS_MESSAGE_TYPE.AWARENESS);
      encoding.writeVarUint8Array(
        awEnc,
        encodeAwarenessUpdate(this.awareness, [this.awareness.clientID]),
      );
      ws.send(encoding.toUint8Array(awEnc));
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || this.destroyed || !(event.data instanceof ArrayBuffer)) return;
      try {
        const decoder = decoding.createDecoder(new Uint8Array(event.data));
        const msgType = decoding.readVarUint(decoder);

        if (msgType === WS_MESSAGE_TYPE.CANVAS) {
          const rawJson = decoding.readVarString(decoder);
          const parsed = JSON.parse(rawJson) as { type?: string; ops?: CanvasOp[] };
          if (parsed.type === 'ops' && Array.isArray(parsed.ops)) {
            const changed = this.canvasDoc.applyOps(parsed.ops);
            if (changed.length > 0) {
              this.persistLocalCache();
              this.emit('shapes', this.getShapes());
            }
          }
        } else if (msgType === WS_MESSAGE_TYPE.AWARENESS) {
          applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this);
        } else if (msgType === WS_MESSAGE_TYPE.CONTROL) {
          const parsed = wsControlEventSchema.safeParse(
            JSON.parse(decoding.readVarString(decoder)),
          );
          if (parsed.success) this.emit('control', parsed.data);
        }
      } catch {
        // Ignore malformed or truncated frames
      }
    };

    ws.onclose = (ev) => {
      if (this.ws === ws) this.ws = null;
      this.setStatus('offline');
      const remoteClients = Array.from(this.awareness.getStates().keys()).filter(
        (id) => id !== this.awareness.clientID,
      );
      if (remoteClients.length > 0) {
        removeAwarenessStates(this.awareness, remoteClients, this);
      }
      this.emit('closed', { code: ev.code, reason: ev.reason });
      if (ev.code === WS_CLOSE_CODE.FORBIDDEN || ev.code === WS_CLOSE_CODE.NOT_FOUND) {
        this.shouldReconnect = false;
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // Close handler triggers backoff reconnection
    };
  }

  private scheduleReconnect(): void {
    if (!this.shouldReconnect || this.destroyed) return;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    const delay = computeReconnectDelayMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.openConnection();
    }, delay);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.shouldReconnect = false;
    this.connectRunId += 1;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
      this.writeLocalCache();
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Canvas unmounted');
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
    this.awareness.destroy();
    this.ydocForAwareness.destroy();
    this.listeners.clear();
  }
}
