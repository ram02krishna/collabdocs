import { randomUUID } from 'node:crypto';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { Gauge } from 'prom-client';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import type { WebSocket } from 'ws';
import {
  compareLamportTs,
  makeRegisterKey,
  parseRegisterKey,
  type CanvasLwwRegister,
  type CanvasOp,
} from '@collabdocs/crdt';
import type { DocStore } from '@collabdocs/db';
import {
  MemoryPubSub,
  WS_CLOSE_CODE,
  WS_MESSAGE_TYPE,
  awarenessChannel,
  canEditRole,
  parseCanvasRegister,
  canvasWireMessageSchema,
  controlChannel,
  docChannel,
  restoreDocContentFromState,
  wsControlEventSchema,
  type Logger,
  type PubSub,
  type Role,
  type Unsubscribe,
  type WsControlEvent,
} from '@collabdocs/shared';
import { MemoryDocStore } from './docStore.js';
import type { GatewayMetrics } from './metrics.js';
import { PersistenceQueue } from './persistenceQueue.js';
import type { TokenBucket } from './rateLimit.js';

export const MAX_SINGLE_UPDATE_BYTES = 1024 * 1024; // 1 MB
export const MAX_RECONSTRUCTED_DOC_BYTES = 20 * 1024 * 1024; // 20 MB

export interface RoomConnection {
  ws: WebSocket;
  userId: string;
  docId: string;
  role: Role;
  missedPongs: number;
  awarenessClientId: number | null;
  tokenBucket?: TokenBucket;
  rateViolations?: number;
  highBufferSince?: number | null;
}

export interface Room {
  docId: string;
  doc: Y.Doc;
  awareness: Awareness;
  connections: Set<RoomConnection>;
  persistence: PersistenceQueue;
  ready: boolean;
  readyPromise: Promise<void>;
  destroyTimer: NodeJS.Timeout | null;
  /** True once teardown has started; the room must no longer accept connections. */
  destroyed: boolean;
  unsubscribers: Unsubscribe[];
  updateHandler: (update: Uint8Array, origin: unknown) => void;
  awarenessUpdateHandler: (
    changed: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => void;
}

export interface RoomManagerOptions {
  logger: Logger;
  nodeId?: string;
  docStore?: DocStore;
  pubsub?: PubSub;
  resolveRole?: (userId: string, docId: string) => Promise<Role | null>;
  roomGracePeriodMs?: number;
  batchWindowMs?: number;
  maxDocBytes?: number;
  maxConnectionsPerDoc?: number;
  persistQueueGauge?: Gauge<string>;
  metrics?: GatewayMetrics;
}

function encodeSyncUpdateFrame(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

function encodeAwarenessFrame(awareness: Awareness, clients: number[]): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.AWARENESS);
  encoding.writeVarUint8Array(encoder, encodeAwarenessUpdate(awareness, clients));
  return encoding.toUint8Array(encoder);
}

function encodeControlFrame(event: WsControlEvent): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.CONTROL);
  encoding.writeVarString(encoder, JSON.stringify(event));
  return encoding.toUint8Array(encoder);
}

const CANVAS_OPS_PER_FRAME = 1200;

function encodeCanvasFrame(payload: { type: 'ops'; ops: CanvasOp[] }): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.CANVAS);
  encoding.writeVarString(encoder, JSON.stringify(payload));
  return encoding.toUint8Array(encoder);
}

function sendCanvasOpsChunked(conn: RoomConnection, ops: CanvasOp[]): void {
  if (ops.length === 0 || conn.ws.readyState !== conn.ws.OPEN) return;
  for (let i = 0; i < ops.length; i += CANVAS_OPS_PER_FRAME) {
    conn.ws.send(encodeCanvasFrame({ type: 'ops', ops: ops.slice(i, i + CANVAS_OPS_PER_FRAME) }));
  }
}

function collectCanvasOpsFromMap(canvasMap: Y.Map<string>): CanvasOp[] {
  const ops: CanvasOp[] = [];
  for (const [key, raw] of canvasMap.entries()) {
    const parsedKey = parseRegisterKey(key);
    if (!parsedKey) continue;
    try {
      const reg = JSON.parse(raw) as CanvasLwwRegister;
      ops.push({
        shapeId: parsedKey.shapeId,
        field: parsedKey.field,
        value: reg.value,
        ts: reg.ts,
      });
    } catch {
      // Ignore malformed register entries
    }
  }
  return ops;
}

function encodePubSubEnvelope(nodeId: string, payload: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarString(encoder, nodeId);
  encoding.writeVarUint8Array(encoder, payload);
  return encoding.toUint8Array(encoder);
}

function decodePubSubEnvelope(raw: Uint8Array): { nodeId: string; payload: Uint8Array } | null {
  try {
    const decoder = decoding.createDecoder(raw);
    const nodeId = decoding.readVarString(decoder);
    const payload = decoding.readVarUint8Array(decoder);
    return { nodeId, payload };
  } catch {
    return null;
  }
}

export function extractAwarenessClientIds(update: Uint8Array): number[] | null {
  try {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const clientIds: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const clientId = decoding.readVarUint(decoder);
      decoding.readVarUint(decoder);
      decoding.readVarString(decoder);
      clientIds.push(clientId);
    }
    return clientIds;
  } catch {
    return null;
  }
}

export class RoomManager {
  public readonly nodeId: string;
  private readonly rooms = new Map<string, Room>();
  private readonly logger: Logger;
  private readonly docStore: DocStore;
  private readonly pubsub: PubSub;
  private readonly resolveRole?: (userId: string, docId: string) => Promise<Role | null>;
  private readonly roomGracePeriodMs: number;
  private readonly batchWindowMs: number;
  private readonly maxDocBytes: number;
  private readonly maxConnectionsPerDoc: number;
  private readonly persistQueueGauge: Gauge<string>;
  private readonly metrics?: GatewayMetrics;
  private totalQueuedBytes = 0;

  constructor(options: RoomManagerOptions) {
    this.nodeId = options.nodeId ?? randomUUID();
    this.logger = options.logger;
    this.docStore = options.docStore ?? new MemoryDocStore();
    this.pubsub = options.pubsub ?? new MemoryPubSub();
    this.resolveRole = options.resolveRole;
    this.roomGracePeriodMs = options.roomGracePeriodMs ?? 30_000;
    this.batchWindowMs = options.batchWindowMs ?? 150;
    this.maxDocBytes = options.maxDocBytes ?? MAX_RECONSTRUCTED_DOC_BYTES;
    this.maxConnectionsPerDoc = options.maxConnectionsPerDoc ?? 200;
    this.metrics = options.metrics;
    this.persistQueueGauge =
      options.persistQueueGauge ??
      options.metrics?.persistQueueBytes ??
      new Gauge({
        name: 'collabdocs_gateway_persist_queue_bytes',
        help: 'Total queued CRDT update bytes awaiting Postgres flush',
        registers: [],
      });
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  getQueuedBytes(): number {
    return this.totalQueuedBytes;
  }

  getRoom(docId: string): Room | undefined {
    return this.rooms.get(docId);
  }

  private getOrCreateRoom(docId: string): Room {
    const existing = this.rooms.get(docId);
    if (existing) {
      if (existing.destroyTimer) {
        clearTimeout(existing.destroyTimer);
        existing.destroyTimer = null;
      }
      return existing;
    }

    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    const connections = new Set<RoomConnection>();
    const unsubscribers: Unsubscribe[] = [];

    const persistence = new PersistenceQueue({
      docId,
      docStore: this.docStore,
      logger: this.logger,
      batchWindowMs: this.batchWindowMs,
      onQueuedBytesChange: (delta) => {
        this.totalQueuedBytes = Math.max(0, this.totalQueuedBytes + delta);
        this.persistQueueGauge.set(this.totalQueuedBytes);
      },
    });

    // Running estimate of the encoded document size. Re-encoding the whole document on every
    // keystroke is O(document size), so the exact size is only recomputed when the estimate
    // (which can only over-count) crosses the limit.
    let approxBytes = 0;

    const updateHandler = (update: Uint8Array, origin: unknown) => {
      if (origin === 'load') {
        return;
      }

      approxBytes += update.byteLength;
      if (approxBytes > this.maxDocBytes) {
        approxBytes = Y.encodeStateAsUpdate(doc).byteLength;
        if (approxBytes > this.maxDocBytes) {
          this.logger.warn({ docId }, 'Reconstructed document exceeded maxDocBytes; closing room');
          for (const c of connections) {
            c.ws.close(WS_CLOSE_CODE.MESSAGE_TOO_BIG, 'Document size limit exceeded');
          }
          return;
        }
      }

      // Only the originating node persists and publishes to Redis; updates from Redis are local-only.
      if (origin !== 'redis') {
        const userId =
          origin && typeof origin === 'object' && 'userId' in origin
            ? String((origin as RoomConnection).userId)
            : undefined;
        persistence.enqueue(update, userId);

        const envelope = encodePubSubEnvelope(this.nodeId, update);
        this.metrics?.wsMessagesBroadcastTotal.inc({ channel: 'pubsub' });
        void this.pubsub.publish(docChannel(docId), envelope).catch((err: unknown) => {
          this.logger.warn({ err, docId }, 'Failed to publish doc update to PubSub');
        });
      }

      const frame = encodeSyncUpdateFrame(update);
      for (const conn of connections) {
        if (conn === origin) continue;
        if (conn.ws.readyState === conn.ws.OPEN) {
          this.metrics?.wsMessagesBroadcastTotal.inc({ channel: 'local' });
          conn.ws.send(frame);
        }
      }
    };

    const awarenessUpdateHandler = (
      changed: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      const changedClients = [...changed.added, ...changed.updated, ...changed.removed];
      if (changedClients.length === 0) return;

      const awarenessBytes = encodeAwarenessUpdate(awareness, changedClients);

      if (origin !== 'redis') {
        const envelope = encodePubSubEnvelope(this.nodeId, awarenessBytes);
        void this.pubsub.publish(awarenessChannel(docId), envelope).catch((err: unknown) => {
          this.logger.warn({ err, docId }, 'Failed to publish awareness update to PubSub');
        });
      }

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.AWARENESS);
      encoding.writeVarUint8Array(encoder, awarenessBytes);
      const frame = encoding.toUint8Array(encoder);

      for (const conn of connections) {
        if (conn === origin) continue;
        if (conn.ws.readyState === conn.ws.OPEN) {
          conn.ws.send(frame);
        }
      }
    };

    doc.on('update', updateHandler);
    awareness.on('update', awarenessUpdateHandler);

    const canvasMap = doc.getMap<string>('canvas_registers');
    canvasMap.observe((event, transaction) => {
      if (transaction.origin === 'load') return;
      const ops: CanvasOp[] = [];
      for (const key of event.keysChanged) {
        const raw = canvasMap.get(key);
        const parsedKey = parseRegisterKey(key);
        if (!raw || !parsedKey) continue;
        try {
          const reg = JSON.parse(raw) as CanvasLwwRegister;
          ops.push({
            shapeId: parsedKey.shapeId,
            field: parsedKey.field,
            value: reg.value,
            ts: reg.ts,
          });
        } catch {
          // Ignore malformed register entry
        }
      }
      if (ops.length === 0) return;
      for (const conn of connections) {
        if (conn !== transaction.origin) sendCanvasOpsChunked(conn, ops);
      }

      // Y.Map settles concurrent writes by its own ordering, not by Lamport time. If a remote
      // update replaced a newer register, write the newer one back (persisted and published).
      if (transaction.origin !== 'redis') return;
      const newer: Array<[string, string]> = [];
      for (const [key, change] of event.changes.keys) {
        const oldRaw = change.oldValue as string | undefined;
        const before = parseCanvasRegister(oldRaw);
        const after = parseCanvasRegister(canvasMap.get(key));
        if (oldRaw && before && after && compareLamportTs(before.ts, after.ts) > 0) {
          newer.push([key, oldRaw]);
        }
      }
      if (newer.length === 0) return;
      doc.transact(() => {
        for (const [key, raw] of newer) canvasMap.set(key, raw);
      }, 'lww-repair');
    });

    const room: Room = {
      docId,
      doc,
      awareness,
      connections,
      persistence,
      ready: false,
      readyPromise: Promise.resolve(),
      destroyTimer: null,
      destroyed: false,
      unsubscribers,
      updateHandler,
      awarenessUpdateHandler,
    };

    const bufferedUpdates: Uint8Array[] = [];
    const bufferedAwareness: Uint8Array[] = [];

    // Subscribe to Redis channels before loading from Postgres so concurrent updates are not missed.
    room.readyPromise = (async () => {
      const unsubDoc = await this.pubsub.subscribe(docChannel(docId), (raw) => {
        const decoded = decodePubSubEnvelope(raw);
        if (!decoded || decoded.nodeId === this.nodeId) return;
        if (!room.ready) {
          bufferedUpdates.push(decoded.payload);
          return;
        }
        try {
          Y.applyUpdate(doc, decoded.payload, 'redis');
        } catch (err) {
          // A malformed message from the bus must never take the whole gateway down.
          this.logger.warn({ err, docId }, 'Ignoring malformed doc update from PubSub');
        }
      });
      unsubscribers.push(unsubDoc);

      const unsubAw = await this.pubsub.subscribe(awarenessChannel(docId), (raw) => {
        const decoded = decodePubSubEnvelope(raw);
        if (!decoded || decoded.nodeId === this.nodeId) return;
        if (!room.ready) {
          bufferedAwareness.push(decoded.payload);
          return;
        }
        try {
          applyAwarenessUpdate(awareness, decoded.payload, 'redis');
        } catch (err) {
          this.logger.warn({ err, docId }, 'Ignoring malformed awareness update from PubSub');
        }
      });
      unsubscribers.push(unsubAw);

      const unsubCtrl = await this.pubsub.subscribe(controlChannel(docId), (raw) => {
        void this.handleControlMessage(room, raw);
      });
      unsubscribers.push(unsubCtrl);

      const state = await this.docStore.load(docId);
      if (state.snapshot) {
        Y.applyUpdate(doc, state.snapshot, 'load');
      }
      for (const u of state.updates) {
        Y.applyUpdate(doc, u, 'load');
      }
      for (const buffered of bufferedUpdates) {
        try {
          Y.applyUpdate(doc, buffered, 'redis');
        } catch (err) {
          this.logger.warn({ err, docId }, 'Ignoring malformed buffered doc update');
        }
      }
      for (const bufferedAw of bufferedAwareness) {
        try {
          applyAwarenessUpdate(awareness, bufferedAw, 'redis');
        } catch (err) {
          this.logger.warn({ err, docId }, 'Ignoring malformed buffered awareness update');
        }
      }

      approxBytes = Y.encodeStateAsUpdate(doc).byteLength;
      if (approxBytes > this.maxDocBytes) {
        throw new Error('Reconstructed document exceeds maximum allowed size');
      }
      room.ready = true;
    })().catch(async (err: unknown) => {
      this.logger.error({ err, docId }, 'Failed to initialize room');
      await Promise.allSettled(unsubscribers.map((u) => u()));
      doc.off('update', updateHandler);
      awareness.off('update', awarenessUpdateHandler);
      awareness.destroy();
      doc.destroy();
      this.rooms.delete(docId);
      throw err;
    });

    this.rooms.set(docId, room);
    this.metrics?.wsRoomsActive.set(this.rooms.size);
    this.logger.info({ docId, nodeId: this.nodeId }, 'Created room and loading persisted state');
    return room;
  }

  private async handleControlMessage(room: Room, raw: Uint8Array): Promise<void> {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return;
    }

    const wrapper = parsedJson as { event?: unknown };
    const parsedEvent = wsControlEventSchema.safeParse(wrapper?.event ?? parsedJson);
    if (!parsedEvent.success) return;

    const event = parsedEvent.data;
    if (event.docId !== room.docId) return;

    if (event.type === 'doc_deleted') {
      const frame = encodeControlFrame(event);
      for (const conn of [...room.connections]) {
        if (conn.ws.readyState === conn.ws.OPEN) {
          conn.ws.send(frame);
          conn.ws.close(WS_CLOSE_CODE.FORBIDDEN, 'Document deleted');
        }
      }
      return;
    }

    if (event.type === 'role_changed' || event.type === 'access_revoked') {
      const targetUserId = event.userId;
      let resolvedRole: Role | null = event.type === 'role_changed' ? event.role : null;

      if (this.resolveRole) {
        try {
          resolvedRole = await this.resolveRole(targetUserId, room.docId);
        } catch (err) {
          this.logger.warn({ err, docId: room.docId, targetUserId }, 'Failed to re-resolve role');
        }
      }

      for (const conn of [...room.connections]) {
        if (conn.userId !== targetUserId) continue;
        if (!resolvedRole) {
          if (conn.ws.readyState === conn.ws.OPEN) {
            conn.ws.send(
              encodeControlFrame({
                type: 'access_revoked',
                docId: room.docId,
                userId: targetUserId,
              }),
            );
            conn.ws.close(WS_CLOSE_CODE.FORBIDDEN, 'Document access revoked');
          }
        } else {
          conn.role = resolvedRole;
          if (conn.ws.readyState === conn.ws.OPEN) {
            conn.ws.send(
              encodeControlFrame({
                type: 'role_changed',
                docId: room.docId,
                userId: targetUserId,
                role: resolvedRole,
              }),
            );
          }
        }
      }
      return;
    }

    if (event.type === 'doc_restored') {
      // The API may have appended the restore update straight to Postgres (no internal gateway
      // URL configured). Pull it into the live document so connected clients see it now.
      await this.reloadFromStore(room);
    }

    // Forward doc_restored / comment_updated control notifications
    const frame = encodeControlFrame(event);
    for (const conn of room.connections) {
      if (conn.ws.readyState === conn.ws.OPEN) {
        conn.ws.send(frame);
      }
    }
  }

  /**
   * Re-applies the persisted state to the live document. Yjs updates are idempotent, so this only
   * introduces what the store has and the room is missing. Applied with origin 'redis' so it is
   * broadcast to local clients but neither re-persisted nor re-published.
   */
  private async reloadFromStore(room: Room): Promise<void> {
    try {
      await room.readyPromise;
      const state = await this.docStore.load(room.docId);
      if (room.destroyed) return;
      room.doc.transact(() => {
        if (state.snapshot) Y.applyUpdate(room.doc, state.snapshot, 'redis');
        for (const u of state.updates) Y.applyUpdate(room.doc, u, 'redis');
      }, 'redis');
    } catch (err) {
      this.logger.warn({ err, docId: room.docId }, 'Failed to reload document from store');
    }
  }

  async addConnection(conn: RoomConnection): Promise<Room | null> {
    const room = this.getOrCreateRoom(conn.docId);

    try {
      await room.readyPromise;
    } catch (err) {
      const closeCode =
        err instanceof Error && err.message.includes('maximum allowed size')
          ? WS_CLOSE_CODE.MESSAGE_TOO_BIG
          : WS_CLOSE_CODE.INTERNAL_ERROR;
      if (conn.ws.readyState === conn.ws.OPEN || conn.ws.readyState === conn.ws.CONNECTING) {
        conn.ws.close(closeCode, 'Failed to load document');
      }
      return null;
    }

    if (conn.ws.readyState !== conn.ws.OPEN) {
      return null;
    }

    if (room.connections.size >= this.maxConnectionsPerDoc) {
      this.logger.warn({ docId: conn.docId }, 'Document connection cap reached');
      conn.ws.close(WS_CLOSE_CODE.RATE_LIMITED, 'Document connection limit reached');
      return null;
    }

    room.connections.add(conn);

    // Send initial sync step1
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, WS_MESSAGE_TYPE.SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, room.doc);
    conn.ws.send(encoding.toUint8Array(syncEncoder));

    // Send existing awareness states if present
    const existingClients = Array.from(room.awareness.getStates().keys());
    if (existingClients.length > 0) {
      conn.ws.send(encodeAwarenessFrame(room.awareness, existingClients));
    }

    // Send existing custom CRDT canvas state if present
    const canvasMap = room.doc.getMap<string>('canvas_registers');
    if (canvasMap.size > 0) {
      sendCanvasOpsChunked(conn, collectCanvasOpsFromMap(canvasMap));
    }

    return room;
  }

  handleMessage(conn: RoomConnection, rawData: Uint8Array): void {
    const room = this.rooms.get(conn.docId);
    if (!room || !room.ready) return;

    if (rawData.byteLength > MAX_SINGLE_UPDATE_BYTES) {
      this.logger.warn(
        { docId: conn.docId, userId: conn.userId, bytes: rawData.byteLength },
        'Rejected message exceeding 1 MB limit',
      );
      conn.ws.close(WS_CLOSE_CODE.MESSAGE_TOO_BIG, 'Update exceeds 1 MB limit');
      return;
    }

    let decoder: decoding.Decoder;
    let messageType: number;
    try {
      decoder = decoding.createDecoder(rawData);
      messageType = decoding.readVarUint(decoder);
    } catch {
      this.logger.warn({ docId: conn.docId, userId: conn.userId }, 'Malformed binary frame');
      return;
    }

    if (messageType === WS_MESSAGE_TYPE.SYNC) {
      this.metrics?.wsMessagesReceivedTotal.inc({ type: 'sync' });
      const syncStart = performance.now();
      this.handleSyncMessage(room, conn, decoder);
      this.metrics?.syncPropagationDurationSeconds.observe((performance.now() - syncStart) / 1000);
      return;
    }

    if (messageType === WS_MESSAGE_TYPE.AWARENESS) {
      this.metrics?.wsMessagesReceivedTotal.inc({ type: 'awareness' });
      this.handleAwarenessMessage(room, conn, decoder);
      return;
    }

    if (messageType === WS_MESSAGE_TYPE.CANVAS) {
      this.metrics?.wsMessagesReceivedTotal.inc({ type: 'canvas' });
      this.handleCanvasMessage(room, conn, decoder);
      return;
    }

    this.logger.debug({ docId: conn.docId, messageType }, 'Ignoring unsupported message type');
  }

  private handleCanvasMessage(room: Room, conn: RoomConnection, decoder: decoding.Decoder): void {
    let rawJson: string;
    try {
      rawJson = decoding.readVarString(decoder);
    } catch {
      return;
    }

    let parsed: ReturnType<typeof canvasWireMessageSchema.safeParse>;
    try {
      parsed = canvasWireMessageSchema.safeParse(JSON.parse(rawJson));
    } catch {
      return;
    }
    if (!parsed.success) {
      return;
    }

    const canvasMap = room.doc.getMap<string>('canvas_registers');
    if (parsed.data.type === 'sync_req') {
      sendCanvasOpsChunked(conn, collectCanvasOpsFromMap(canvasMap));
      return;
    }

    if (!canEditRole(conn.role)) {
      this.logger.debug(
        { docId: conn.docId, userId: conn.userId, role: conn.role },
        'Dropped mutating canvas ops from non-editor connection',
      );
      return;
    }

    room.doc.transact(() => {
      for (const op of parsed.data.type === 'ops' ? parsed.data.ops : []) {
        const key = makeRegisterKey(op.shapeId, op.field as CanvasOp['field']);
        const existingRaw = canvasMap.get(key);
        let shouldWrite = true;
        if (existingRaw) {
          try {
            const existing = JSON.parse(existingRaw) as CanvasLwwRegister;
            shouldWrite = compareLamportTs(op.ts, existing.ts) > 0;
          } catch {
            shouldWrite = true;
          }
        }
        if (shouldWrite) {
          canvasMap.set(key, JSON.stringify({ value: op.value, ts: op.ts }));
        }
      }
    }, conn);
  }

  private handleSyncMessage(room: Room, conn: RoomConnection, decoder: decoding.Decoder): void {
    const remaining = decoding.readTailAsUint8Array(decoder);
    const peekDecoder = decoding.createDecoder(remaining);
    let syncType: number;
    try {
      syncType = decoding.readVarUint(peekDecoder);
    } catch {
      return;
    }

    if (
      (syncType === syncProtocol.messageYjsSyncStep2 ||
        syncType === syncProtocol.messageYjsUpdate) &&
      !canEditRole(conn.role)
    ) {
      this.logger.debug(
        { docId: conn.docId, userId: conn.userId, role: conn.role, syncType },
        'Dropped mutating sync message from non-editor connection',
      );
      return;
    }

    const msgDecoder = decoding.createDecoder(remaining);
    const replyEncoder = encoding.createEncoder();
    encoding.writeVarUint(replyEncoder, WS_MESSAGE_TYPE.SYNC);

    try {
      syncProtocol.readSyncMessage(msgDecoder, replyEncoder, room.doc, conn);
    } catch (err) {
      this.logger.warn(
        { err, docId: conn.docId, userId: conn.userId },
        'Failed to process sync message',
      );
      return;
    }

    if (encoding.length(replyEncoder) > 1 && conn.ws.readyState === conn.ws.OPEN) {
      conn.ws.send(encoding.toUint8Array(replyEncoder));
    }
  }

  private handleAwarenessMessage(
    room: Room,
    conn: RoomConnection,
    decoder: decoding.Decoder,
  ): void {
    let payload: Uint8Array;
    try {
      payload = decoding.readVarUint8Array(decoder);
    } catch {
      return;
    }

    const clientIds = extractAwarenessClientIds(payload);
    if (!clientIds || clientIds.length === 0) {
      return;
    }

    for (const clientId of clientIds) {
      const ownedByOther = Array.from(room.connections).some(
        (other) => other !== conn && other.awarenessClientId === clientId,
      );
      if (ownedByOther) {
        this.logger.warn(
          { docId: conn.docId, userId: conn.userId, spoofedClientId: clientId },
          'Dropped spoofed awareness update for foreign clientId',
        );
        return;
      }
      if (conn.awarenessClientId !== null && conn.awarenessClientId !== clientId) {
        this.logger.warn(
          {
            docId: conn.docId,
            userId: conn.userId,
            ownedClientId: conn.awarenessClientId,
            attemptedClientId: clientId,
          },
          'Dropped awareness update for unowned clientId',
        );
        return;
      }
      conn.awarenessClientId = clientId;
    }

    try {
      applyAwarenessUpdate(room.awareness, payload, conn);
    } catch (err) {
      this.logger.warn({ err, docId: conn.docId }, 'Failed to apply awareness update');
    }
  }

  removeConnection(conn: RoomConnection): void {
    const room = this.rooms.get(conn.docId);
    if (!room) return;

    room.connections.delete(conn);

    if (conn.awarenessClientId !== null) {
      removeAwarenessStates(room.awareness, [conn.awarenessClientId], conn);
    }

    if (room.connections.size === 0) {
      void room.persistence.flush();
      this.scheduleDestroy(room);
    }
  }

  private scheduleDestroy(room: Room, delayMs: number = this.roomGracePeriodMs): void {
    if (room.destroyTimer || room.destroyed) return;
    room.destroyTimer = setTimeout(() => {
      room.destroyTimer = null;
      void this.destroyRoom(room.docId);
    }, delayMs);
  }

  /**
   * Tears down an idle room. Safe against concurrent joins (the room stays registered until the
   * final flush succeeded and nobody is connected) and never discards unpersisted edits.
   */
  async destroyRoom(docId: string, options: { force?: boolean } = {}): Promise<void> {
    const room = this.rooms.get(docId);
    if (!room || room.destroyed) return;
    if (room.destroyTimer) {
      clearTimeout(room.destroyTimer);
      room.destroyTimer = null;
    }
    if (!options.force && room.connections.size > 0) return;

    await room.persistence.flush();

    if (!options.force) {
      // Someone joined while flushing, or the store is unavailable: keep the room (and its data).
      if (room.connections.size > 0) return;
      if (room.persistence.getQueuedBytes() > 0) {
        this.logger.warn({ docId }, 'Room has unpersisted updates; postponing teardown');
        this.scheduleDestroy(room, Math.max(this.roomGracePeriodMs, 5_000));
        return;
      }
    }

    // No awaits between the checks above and unregistering, so a new connection either joined the
    // room before this point (and aborted the teardown) or will create a fresh room afterwards.
    room.destroyed = true;
    this.rooms.delete(docId);
    this.metrics?.wsRoomsActive.set(this.rooms.size);

    await Promise.allSettled(room.unsubscribers.map((u) => u()));
    await room.persistence.dispose();
    room.doc.off('update', room.updateHandler);
    room.awareness.off('update', room.awarenessUpdateHandler);
    room.awareness.destroy();
    room.doc.destroy();
    this.logger.info({ docId, nodeId: this.nodeId }, 'Destroyed idle room');
  }

  async flushAll(): Promise<void> {
    await Promise.all(Array.from(this.rooms.values()).map((room) => room.persistence.flush()));
  }

  async restoreDocument(docId: string, versionState: Uint8Array, userId?: string): Promise<void> {
    const room = this.getOrCreateRoom(docId);
    await room.readyPromise;
    restoreDocContentFromState(room.doc, versionState, userId ? { userId } : 'restore-forward');
    await room.persistence.flush();
    // A restore may be the only thing that ever touches this room on this node; do not leak it.
    if (room.connections.size === 0) this.scheduleDestroy(room);
    this.logger.info({ docId, userId }, 'Restored document forward via transaction');
  }

  async closeAll(
    code: number = WS_CLOSE_CODE.GOING_AWAY,
    reason = 'Server shutting down',
  ): Promise<void> {
    await this.flushAll();
    const docIds = Array.from(this.rooms.keys());
    for (const room of this.rooms.values()) {
      for (const conn of room.connections) {
        conn.ws.close(code, reason);
      }
    }
    await Promise.all(docIds.map((docId) => this.destroyRoom(docId, { force: true })));
  }
}
