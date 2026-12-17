import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import {
  CanvasDoc,
  type CanvasOp,
  type CanvasRegisterMap,
  type CanvasShape,
  type CanvasShapeKind,
  generateKeyBetween,
} from '@collabdocs/crdt';
import {
  WS_CLOSE_CODE,
  WS_MESSAGE_TYPE,
  wsControlEventSchema,
  type WsControlEvent,
} from '@collabdocs/shared';
import { api } from '../api';
import { colorForUserId, computeReconnectDelayMs, type CollabStatus } from './provider';

export interface CanvasPresenceUser {
  clientId: number;
  id: string;
  name: string;
  color: string;
  cursor?: { x: number; y: number } | null;
}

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

  constructor(
    public readonly docId: string,
    public readonly user: { id: string; name: string },
  ) {
    this.canvasDoc = new CanvasDoc(user.id);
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

  private persistLocalCache(): void {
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
      };
      if (!typed.user?.name) continue;
      users.push({
        clientId,
        id: typed.user.id ?? String(clientId),
        name: typed.user.name,
        color: typed.user.color ?? colorForUserId(typed.user.id ?? String(clientId)),
        cursor: typed.pointer ?? null,
      });
    }
    this.emit('awareness', users);
  }

  getShapes(): CanvasShape[] {
    return this.canvasDoc.getShapes();
  }

  setPointer(point: { x: number; y: number } | null): void {
    this.awareness.setLocalStateField('pointer', point);
  }

  private sendOps(ops: CanvasOp[]): void {
    if (ops.length === 0) return;
    this.persistLocalCache();
    this.emit('shapes', this.canvasDoc.getShapes());

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.CANVAS);
    encoding.writeVarString(encoder, JSON.stringify({ type: 'ops', ops }));
    this.ws.send(encoding.toUint8Array(encoder));
  }

  addShape(kind: CanvasShapeKind): CanvasShape {
    const shapes = this.canvasDoc.getShapes();
    const lastZ = shapes.length > 0 ? shapes[shapes.length - 1]!.zIndex : null;
    const zIndex = generateKeyBetween(lastZ, null);
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `shape-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const defaults: Record<
      CanvasShapeKind,
      { width: number; height: number; fill: string; text: string }
    > = {
      rect: { width: 180, height: 110, fill: '#dbeafe', text: 'Rectangle' },
      ellipse: { width: 150, height: 110, fill: '#dcfce7', text: 'Ellipse' },
      sticky: { width: 180, height: 140, fill: '#fef08a', text: 'Sticky note' },
      text: { width: 200, height: 50, fill: 'transparent', text: 'Text block' },
    };
    const preset = defaults[kind];
    const shape: Omit<CanvasShape, 'deleted'> = {
      id,
      kind,
      x: 120 + (shapes.length % 5) * 40,
      y: 100 + (shapes.length % 4) * 35,
      width: preset.width,
      height: preset.height,
      fill: preset.fill,
      text: preset.text,
      zIndex,
    };

    const ops = this.canvasDoc.createShape(shape);
    this.sendOps(ops);
    return { ...shape, deleted: false };
  }

  updateShape(shapeId: string, patch: Partial<Omit<CanvasShape, 'id' | 'deleted'>>): void {
    const ops = this.canvasDoc.updateShape(shapeId, patch);
    this.sendOps(ops);
  }

  bringForward(shapeId: string): void {
    const shapes = this.canvasDoc.getShapes();
    const idx = shapes.findIndex((s) => s.id === shapeId);
    if (idx === -1 || idx === shapes.length - 1) return;
    const afterNext = idx + 2 < shapes.length ? shapes[idx + 2]!.zIndex : null;
    const prev = shapes[idx + 1]!.zIndex;
    const nextZ = generateKeyBetween(prev, afterNext);
    this.updateShape(shapeId, { zIndex: nextZ });
  }

  sendBackward(shapeId: string): void {
    const shapes = this.canvasDoc.getShapes();
    const idx = shapes.findIndex((s) => s.id === shapeId);
    if (idx <= 0) return;
    const beforePrev = idx - 2 >= 0 ? shapes[idx - 2]!.zIndex : null;
    const next = shapes[idx - 1]!.zIndex;
    const nextZ = generateKeyBetween(beforePrev, next);
    this.updateShape(shapeId, { zIndex: nextZ });
  }

  deleteShape(shapeId: string): void {
    const ops = this.canvasDoc.deleteShape(shapeId);
    this.sendOps(ops);
  }

  connect(): void {
    if (this.destroyed) return;
    this.shouldReconnect = true;
    void this.openConnection();
  }

  private async openConnection(): Promise<void> {
    if (!this.shouldReconnect || this.destroyed) return;
    this.setStatus('connecting');

    let ticketUrl: string;
    try {
      const res = await api.mintWsTicket(this.docId);
      ticketUrl = res.url;
    } catch {
      this.setStatus('offline');
      this.scheduleReconnect();
      return;
    }
    if (!this.shouldReconnect || this.destroyed) return;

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
      if (localOps.length > 0) {
        const pushEnc = encoding.createEncoder();
        encoding.writeVarUint(pushEnc, WS_MESSAGE_TYPE.CANVAS);
        encoding.writeVarString(pushEnc, JSON.stringify({ type: 'ops', ops: localOps }));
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
      if (this.ws !== ws || !(event.data instanceof ArrayBuffer)) return;
      const decoder = decoding.createDecoder(new Uint8Array(event.data));
      const msgType = decoding.readVarUint(decoder);

      if (msgType === WS_MESSAGE_TYPE.CANVAS) {
        const rawJson = decoding.readVarString(decoder);
        try {
          const parsed = JSON.parse(rawJson) as { type?: string; ops?: CanvasOp[] };
          if (parsed.type === 'ops' && Array.isArray(parsed.ops)) {
            const changed = this.canvasDoc.applyOps(parsed.ops);
            if (changed.length > 0) {
              this.persistLocalCache();
              this.emit('shapes', this.canvasDoc.getShapes());
            }
          }
        } catch {
          // Ignore malformed canvas payload
        }
      } else if (msgType === WS_MESSAGE_TYPE.AWARENESS) {
        try {
          applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(decoder), this);
        } catch {
          // Ignore malformed awareness payload
        }
      } else if (msgType === WS_MESSAGE_TYPE.CONTROL) {
        try {
          const parsed = wsControlEventSchema.safeParse(
            JSON.parse(decoding.readVarString(decoder)),
          );
          if (parsed.success) this.emit('control', parsed.data);
        } catch {
          // Ignore malformed control event
        }
      }
    };

    ws.onclose = (ev) => {
      if (this.ws === ws) this.ws = null;
      this.setStatus('offline');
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
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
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
