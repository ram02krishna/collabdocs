import { Awareness } from 'y-protocols/awareness';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';

export type CollabStatus = 'connecting' | 'synced' | 'offline';

export type CollabEventMap = {
  status: (status: CollabStatus) => void;
  localSaved: (saved: boolean) => void;
  awareness: () => void;
  control: (event: unknown) => void;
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

export interface CollabProviderOptions {
  docId: string;
  user: {
    id: string;
    name: string;
  };
  enableIndexedDb?: boolean;
}

/**
 * Coordinates local Y.Doc state, IndexedDB offline persistence, and Yjs Awareness.
 * Note: In Phase 4, connect() and disconnect() are local-only stubs, so two browser
 * tabs do not sync with each other yet until the WebSocket gateway lands in Phase 5.
 */
export class CollabProvider {
  public readonly doc: Y.Doc;
  public readonly awareness: Awareness;
  public readonly docId: string;
  private statusValue: CollabStatus = 'offline';
  private localSavedValue = false;
  private indexedDb: IndexeddbPersistence | null = null;
  private readonly listeners = new Map<keyof CollabEventMap, Set<(...args: never[]) => void>>();

  constructor(options: CollabProviderOptions) {
    this.docId = options.docId;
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

    this.doc.on('update', () => {
      if (this.indexedDb) {
        this.localSavedValue = true;
        this.emit('localSaved', true);
      }
    });

    this.awareness.on('change', () => {
      this.emit('awareness');
    });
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
    // Stub in Phase 4; network sync arrives in Phase 5.
    this.setStatus('connecting');
    this.setStatus('offline');
  }

  disconnect(): void {
    this.setStatus('offline');
  }

  destroy(): void {
    this.disconnect();
    this.awareness.destroy();
    void this.indexedDb?.destroy();
    this.doc.destroy();
    this.listeners.clear();
  }
}
