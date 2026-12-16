import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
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
  WS_CLOSE_CODE,
  WS_MESSAGE_TYPE,
  canEditRole,
  type Logger,
  type Role,
} from '@collabdocs/shared';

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
  destroyTimer: NodeJS.Timeout | null;
  updateHandler: (update: Uint8Array, origin: unknown) => void;
  awarenessUpdateHandler: (
    changed: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => void;
}

export interface RoomManagerOptions {
  logger: Logger;
  roomGracePeriodMs?: number;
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

/**
 * Extracts client IDs carried inside a y-protocols awareness payload without mutating state.
 */
export function extractAwarenessClientIds(update: Uint8Array): number[] | null {
  try {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const clientIds: number[] = [];
    for (let i = 0; i < count; i += 1) {
      const clientId = decoding.readVarUint(decoder);
      decoding.readVarUint(decoder); // clock
      decoding.readVarString(decoder); // JSON state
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
  private readonly roomGracePeriodMs: number;

  constructor(options: RoomManagerOptions) {
    this.logger = options.logger;
    this.roomGracePeriodMs = options.roomGracePeriodMs ?? 30_000;
  }

  getRoomCount(): number {
    return this.rooms.size;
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

    const updateHandler = (update: Uint8Array, origin: unknown) => {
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
      destroyTimer: null,
      updateHandler,
      awarenessUpdateHandler,
    };

    this.rooms.set(docId, room);
    this.logger.info({ docId }, 'Created in-memory room');
    return room;
  }

  addConnection(conn: RoomConnection): Room {
    const room = this.getOrCreateRoom(conn.docId);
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
    if (!room) return;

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

    // Anti-spoofing: bind one clientId per connection and reject any update claiming another clientId.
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
      room.destroyTimer = setTimeout(() => {
        this.destroyRoom(conn.docId);
      }, this.roomGracePeriodMs);
    }
  }

  destroyRoom(docId: string): void {
    const room = this.rooms.get(docId);
    if (!room) return;
    if (room.destroyTimer) {
      clearTimeout(room.destroyTimer);
      room.destroyTimer = null;
    }
    room.doc.off('update', room.updateHandler);
    room.awareness.off('update', room.awarenessUpdateHandler);
    room.awareness.destroy();
    room.doc.destroy();
    this.rooms.delete(docId);
    this.logger.info({ docId }, 'Destroyed idle room');
  }

  closeAll(code: number = WS_CLOSE_CODE.GOING_AWAY, reason = 'Server shutting down'): void {
    for (const room of this.rooms.values()) {
      for (const conn of room.connections) {
        conn.ws.close(code, reason);
      }
      this.destroyRoom(room.docId);
    }
  }
}
