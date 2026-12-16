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
import type { DocStore } from '@collabdocs/db';
import {
  WS_CLOSE_CODE,
  WS_MESSAGE_TYPE,
  canEditRole,
  type Logger,
  type Role,
} from '@collabdocs/shared';
import { MemoryDocStore } from './docStore.js';
import { PersistenceQueue } from './persistenceQueue.js';

export const MAX_SINGLE_UPDATE_BYTES = 1024 * 1024; // 1 MB
export const MAX_RECONSTRUCTED_DOC_BYTES = 20 * 1024 * 1024; // 20 MB

export interface RoomConnection {
  ws: WebSocket;
  userId: string;
  docId: string;
  role: Role;
  missedPongs: number;
  awarenessClientId: number | null;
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
  updateHandler: (update: Uint8Array, origin: unknown) => void;
  awarenessUpdateHandler: (
    changed: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => void;
}

export interface RoomManagerOptions {
  logger: Logger;
  docStore?: DocStore;
  roomGracePeriodMs?: number;
  batchWindowMs?: number;
  maxDocBytes?: number;
  persistQueueGauge?: Gauge<string>;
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
  private readonly rooms = new Map<string, Room>();
  private readonly logger: Logger;
  private readonly docStore: DocStore;
  private readonly roomGracePeriodMs: number;
  private readonly batchWindowMs: number;
  private readonly maxDocBytes: number;
  private readonly persistQueueGauge: Gauge<string>;
  private totalQueuedBytes = 0;

  constructor(options: RoomManagerOptions) {
    this.logger = options.logger;
    this.docStore = options.docStore ?? new MemoryDocStore();
    this.roomGracePeriodMs = options.roomGracePeriodMs ?? 30_000;
    this.batchWindowMs = options.batchWindowMs ?? 150;
    this.maxDocBytes = options.maxDocBytes ?? MAX_RECONSTRUCTED_DOC_BYTES;
    this.persistQueueGauge =
      options.persistQueueGauge ??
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

    const updateHandler = (update: Uint8Array, origin: unknown) => {
      if (origin === 'load') {
        return;
      }

      // Guard reconstructed document size against runaway payloads.
      if (Y.encodeStateAsUpdate(doc).byteLength > this.maxDocBytes) {
        this.logger.warn({ docId }, 'Reconstructed document exceeded maxDocBytes; closing room');
        for (const c of connections) {
          c.ws.close(WS_CLOSE_CODE.MESSAGE_TOO_BIG, 'Document size limit exceeded');
        }
        return;
      }

      if (origin !== 'redis') {
        const userId =
          origin && typeof origin === 'object' && 'userId' in origin
            ? String((origin as RoomConnection).userId)
            : undefined;
        persistence.enqueue(update, userId);
      }

      const frame = encodeSyncUpdateFrame(update);
      for (const conn of connections) {
        if (conn === origin) continue;
        if (conn.ws.readyState === conn.ws.OPEN) {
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
      const frame = encodeAwarenessFrame(awareness, changedClients);
      for (const conn of connections) {
        if (conn === origin) continue;
        if (conn.ws.readyState === conn.ws.OPEN) {
          conn.ws.send(frame);
        }
      }
    };

    doc.on('update', updateHandler);
    awareness.on('update', awarenessUpdateHandler);

    const room: Room = {
      docId,
      doc,
      awareness,
      connections,
      persistence,
      ready: false,
      readyPromise: Promise.resolve(),
      destroyTimer: null,
      updateHandler,
      awarenessUpdateHandler,
    };

    room.readyPromise = (async () => {
      const state = await this.docStore.load(docId);
      if (state.snapshot) {
        Y.applyUpdate(doc, state.snapshot, 'load');
      }
      for (const u of state.updates) {
        Y.applyUpdate(doc, u, 'load');
      }
      if (Y.encodeStateAsUpdate(doc).byteLength > this.maxDocBytes) {
        throw new Error('Reconstructed document exceeds maximum allowed size');
      }
      room.ready = true;
    })().catch((err: unknown) => {
      this.logger.error({ err, docId }, 'Failed to load document state for room');
      doc.off('update', updateHandler);
      awareness.off('update', awarenessUpdateHandler);
      awareness.destroy();
      doc.destroy();
      this.rooms.delete(docId);
      throw err;
    });

    this.rooms.set(docId, room);
    this.logger.info({ docId }, 'Created room and loading persisted state');
    return room;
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
      this.handleSyncMessage(room, conn, decoder);
      return;
    }

    if (messageType === WS_MESSAGE_TYPE.AWARENESS) {
      this.handleAwarenessMessage(room, conn, decoder);
      return;
    }

    this.logger.debug({ docId: conn.docId, messageType }, 'Ignoring unsupported message type');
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

    if (room.connections.size === 0 && !room.destroyTimer) {
      void room.persistence.flush();
      room.destroyTimer = setTimeout(() => {
        void this.destroyRoom(conn.docId);
      }, this.roomGracePeriodMs);
    }
  }

  async destroyRoom(docId: string): Promise<void> {
    const room = this.rooms.get(docId);
    if (!room) return;
    if (room.destroyTimer) {
      clearTimeout(room.destroyTimer);
      room.destroyTimer = null;
    }
    await room.persistence.dispose();
    room.doc.off('update', room.updateHandler);
    room.awareness.off('update', room.awarenessUpdateHandler);
    room.awareness.destroy();
    room.doc.destroy();
    this.rooms.delete(docId);
    this.logger.info({ docId }, 'Destroyed idle room');
  }

  async flushAll(): Promise<void> {
    await Promise.all(Array.from(this.rooms.values()).map((room) => room.persistence.flush()));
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
    await Promise.all(docIds.map((docId) => this.destroyRoom(docId)));
  }
}
