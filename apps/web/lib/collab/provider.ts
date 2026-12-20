import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import {
  WS_CLOSE_CODE,
  WS_MESSAGE_TYPE,
  wsControlEventSchema,
  type WsControlEvent,
} from '@collabdocs/shared';
import { api } from '../api';

export type CollabStatus = 'connecting' | 'synced' | 'offline';

export type CollabEventMap = {
  status: (status: CollabStatus) => void;
  localSaved: (saved: boolean) => void;
  awareness: () => void;
  control: (event: WsControlEvent) => void;
  closed: (info: { code: number; reason: string }) => void;
};

const USER_COLORS = [
  '#2563eb',
  '#db2777',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#dc2626',
  '#4f46e5',
] as const;

export function colorForUserId(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) | 0;
  }
  return USER_COLORS[Math.abs(hash) % USER_COLORS.length] ?? '#2563eb';
}

export function computeReconnectDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const baseMs = 500;
  const capMs = 30_000;
  const maxDelay = Math.min(capMs, baseMs * 2 ** Math.min(attempt, 10));
  return Math.floor(random() * maxDelay);
}

export interface CollabProviderOptions {
  docId: string;
  user: {
    id: string;
    name: string;
  };
  enableIndexedDb?: boolean;
  fetchTicket?: (docId: string) => Promise<{ url: string; ticket: string }>;
  createWebSocket?: (url: string) => WebSocket;
}

export class CollabProvider {
  public readonly doc: Y.Doc;
  public readonly awareness: Awareness;
  public readonly docId: string;

  private statusValue: CollabStatus = 'offline';
  private localSavedValue = false;
  private indexedDb: IndexeddbPersistence | null = null;
  private readonly listeners = new Map<keyof CollabEventMap, Set<(...args: never[]) => void>>();

  private readonly fetchTicket: (docId: string) => Promise<{ url: string; ticket: string }>;
  private readonly createWebSocket: (url: string) => WebSocket;

  private ws: WebSocket | null = null;
  private shouldReconnect = false;
  private destroyed = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private hiddenSince: number | null = null;
  private pausedWhileHidden = false;
  private connectRunId = 0;

  private readonly onDocUpdateHandler: (update: Uint8Array, origin: unknown) => void;
  private readonly onAwarenessUpdateHandler: (
    changed: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => void;
  private readonly onVisibilityOrFocusHandler: () => void;
  private readonly onOfflineHandler: () => void;
  private readonly onOnlineHandler: () => void;

  constructor(options: CollabProviderOptions) {
    this.docId = options.docId;
    this.fetchTicket = options.fetchTicket ?? ((id) => api.mintWsTicket(id));
    this.createWebSocket = options.createWebSocket ?? ((url) => new WebSocket(url));

    this.doc = new Y.Doc();
    this.awareness = new Awareness(this.doc);
    this.awareness.setLocalStateField('user', {
      id: options.user.id,
      name: options.user.name,
      color: colorForUserId(options.user.id),
    });

    if (options.enableIndexedDb !== false && typeof indexedDB !== 'undefined') {
      this.indexedDb = new IndexeddbPersistence(`collabdocs-${this.docId}`, this.doc);
      this.indexedDb.on('synced', () => {
        this.localSavedValue = true;
        this.emit('localSaved', true);
      });
    }

    this.onDocUpdateHandler = (update: Uint8Array, origin: unknown) => {
      if (this.indexedDb) {
        this.localSavedValue = true;
        this.emit('localSaved', true);
      }
      if (origin === this) return;
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.SYNC);
        syncProtocol.writeUpdate(encoder, update);
        this.ws.send(encoding.toUint8Array(encoder));
      }
    };

    this.onAwarenessUpdateHandler = (
      changed: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      this.emit('awareness');
      if (origin === this) return;
      const clients = [...changed.added, ...changed.updated, ...changed.removed];
      if (clients.length === 0) return;
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, WS_MESSAGE_TYPE.AWARENESS);
        encoding.writeVarUint8Array(encoder, encodeAwarenessUpdate(this.awareness, clients));
        this.ws.send(encoding.toUint8Array(encoder));
      }
    };

    this.onVisibilityOrFocusHandler = () => {
      if (typeof document !== 'undefined') {
        if (document.visibilityState === 'hidden') {
          this.hiddenSince = this.hiddenSince ?? Date.now();
          return;
        }
        this.hiddenSince = null;
      }
      if (this.pausedWhileHidden && this.shouldReconnect && !this.destroyed) {
        this.pausedWhileHidden = false;
        this.reconnectAttempt = 0;
        void this.openConnection();
      }
    };

    this.onOfflineHandler = () => {
      this.connectRunId += 1;
      this.clearReconnectTimer();
      if (this.ws) {
        try {
          this.ws.close(1000, 'Browser offline');
        } catch {
          // Ignore close errors
        }
        this.ws = null;
      }
      this.setStatus('offline');
    };

    this.onOnlineHandler = () => {
      if (!this.shouldReconnect || this.destroyed) return;
      this.pausedWhileHidden = false;
      this.reconnectAttempt = 0;
      this.clearReconnectTimer();
      void this.openConnection();
    };

    this.doc.on('update', this.onDocUpdateHandler);
    this.awareness.on('update', this.onAwarenessUpdateHandler);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityOrFocusHandler);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', this.onVisibilityOrFocusHandler);
      window.addEventListener('offline', this.onOfflineHandler);
      window.addEventListener('online', this.onOnlineHandler);
    }
  }

  get status(): CollabStatus {
    return this.statusValue;
  }

  get localSaved(): boolean {
    return this.localSavedValue;
  }

  on<K extends keyof CollabEventMap>(event: K, listener: CollabEventMap[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as (...args: never[]) => void);
    return () => {
      set?.delete(listener as (...args: never[]) => void);
    };
  }

  protected emit<K extends keyof CollabEventMap>(
    event: K,
    ...args: Parameters<CollabEventMap[K]>
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      (fn as (...a: Parameters<CollabEventMap[K]>) => void)(...args);
    }
  }

  protected setStatus(next: CollabStatus): void {
    if (this.statusValue === next) return;
    this.statusValue = next;
    this.emit('status', next);
  }

  connect(): void {
    if (this.destroyed) return;
    this.shouldReconnect = true;
    this.pausedWhileHidden = false;
    this.clearReconnectTimer();
    void this.openConnection();
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.pausedWhileHidden = false;
    this.connectRunId += 1;
    this.clearReconnectTimer();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnected');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.setStatus('offline');
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private isHiddenOverLimit(): boolean {
    if (typeof document === 'undefined') return false;
    if (document.visibilityState !== 'hidden') return false;
    if (this.hiddenSince === null) {
      this.hiddenSince = Date.now();
      return false;
    }
    return Date.now() - this.hiddenSince > 60_000;
  }

  private scheduleReconnect(): void {
    if (!this.shouldReconnect || this.destroyed) return;
    if (this.isHiddenOverLimit()) {
      this.pausedWhileHidden = true;
      return;
    }
    this.clearReconnectTimer();
    const delay = computeReconnectDelayMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.shouldReconnect || this.destroyed) return;
      if (this.isHiddenOverLimit()) {
        this.pausedWhileHidden = true;
        return;
      }
      void this.openConnection();
    }, delay);
  }

  private async openConnection(): Promise<void> {
    if (!this.shouldReconnect || this.destroyed) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus('offline');
      return;
    }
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
      const res = await this.fetchTicket(this.docId);
      ticketUrl = res.url;
    } catch (err) {
      if (runId !== this.connectRunId || !this.shouldReconnect || this.destroyed) return;
      this.setStatus('offline');
      // Missing/denied documents will not heal by retrying; stop instead of polling forever.
      const status = (err as { status?: unknown } | null)?.status;
      if (status === 401 || status === 403 || status === 404) {
        this.shouldReconnect = false;
        this.emit('closed', {
          code: status === 404 ? WS_CLOSE_CODE.NOT_FOUND : WS_CLOSE_CODE.FORBIDDEN,
          reason: err instanceof Error ? err.message : 'Access denied',
        });
        return;
      }
      this.scheduleReconnect();
      return;
    }

    if (runId !== this.connectRunId || !this.shouldReconnect || this.destroyed) return;

    const ws = this.createWebSocket(ticketUrl);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws || this.destroyed) return;
      this.reconnectAttempt = 0;

      // Send local awareness immediately
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, WS_MESSAGE_TYPE.AWARENESS);
      encoding.writeVarUint8Array(
        awEncoder,
        encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
      );
      ws.send(encoding.toUint8Array(awEncoder));

      // Initiate sync step1 from client
      const syncEncoder = encoding.createEncoder();
      encoding.writeVarUint(syncEncoder, WS_MESSAGE_TYPE.SYNC);
      syncProtocol.writeSyncStep1(syncEncoder, this.doc);
      ws.send(encoding.toUint8Array(syncEncoder));
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws || this.destroyed) return;
      if (!(event.data instanceof ArrayBuffer)) return;
      try {
        this.handleMessage(ws, new Uint8Array(event.data));
      } catch (err) {
        // A single malformed frame must not break the connection handler.
        // eslint-disable-next-line no-console -- only diagnostic for a dropped frame
        console.warn('[collab] Ignoring malformed message', err);
      }
    };

    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.setStatus('offline');
      // Remote presence is stale once disconnected; fresh states arrive after the next sync.
      const remoteClients = Array.from(this.awareness.getStates().keys()).filter(
        (id) => id !== this.doc.clientID,
      );
      if (remoteClients.length > 0) {
        removeAwarenessStates(this.awareness, remoteClients, this);
      }
      this.emit('closed', { code: event.code, reason: event.reason });

      if (event.code === WS_CLOSE_CODE.FORBIDDEN || event.code === WS_CLOSE_CODE.NOT_FOUND) {
        this.shouldReconnect = false;
        return;
      }

      if (this.shouldReconnect && !this.destroyed) {
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose will handle status & reconnect
    };
  }

  private handleMessage(ws: WebSocket, bytes: Uint8Array): void {
    const decoder = decoding.createDecoder(bytes);
    const messageType = decoding.readVarUint(decoder);

    if (messageType === WS_MESSAGE_TYPE.SYNC) {
      const remaining = decoding.readTailAsUint8Array(decoder);
      const peek = decoding.createDecoder(remaining);
      const syncSubType = decoding.readVarUint(peek);

      const syncDecoder = decoding.createDecoder(remaining);
      const replyEncoder = encoding.createEncoder();
      encoding.writeVarUint(replyEncoder, WS_MESSAGE_TYPE.SYNC);
      syncProtocol.readSyncMessage(syncDecoder, replyEncoder, this.doc, this);

      if (syncSubType === syncProtocol.messageYjsSyncStep2) {
        this.setStatus('synced');
      }

      if (encoding.length(replyEncoder) > 1 && ws.readyState === WebSocket.OPEN) {
        ws.send(encoding.toUint8Array(replyEncoder));
      }
      return;
    }

    if (messageType === WS_MESSAGE_TYPE.AWARENESS) {
      const payload = decoding.readVarUint8Array(decoder);
      applyAwarenessUpdate(this.awareness, payload, this);
      return;
    }

    if (messageType === WS_MESSAGE_TYPE.CONTROL) {
      const rawJson = decoding.readVarString(decoder);
      try {
        const parsed = wsControlEventSchema.safeParse(JSON.parse(rawJson));
        if (parsed.success) {
          this.emit('control', parsed.data);
        }
      } catch {
        // Ignore malformed control payload
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.disconnect();
    this.doc.off('update', this.onDocUpdateHandler);
    this.awareness.off('update', this.onAwarenessUpdateHandler);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityOrFocusHandler);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', this.onVisibilityOrFocusHandler);
      window.removeEventListener('offline', this.onOfflineHandler);
      window.removeEventListener('online', this.onOnlineHandler);
    }
    this.awareness.destroy();
    void this.indexedDb?.destroy();
    this.doc.destroy();
    this.listeners.clear();
  }
}
