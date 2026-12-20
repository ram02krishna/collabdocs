import * as Y from 'yjs';
import type { DocStore } from '@collabdocs/db';
import type { Logger } from '@collabdocs/shared';

export interface PersistenceQueueOptions {
  docId: string;
  docStore: DocStore;
  logger: Logger;
  batchWindowMs?: number;
  touchThrottleMs?: number;
  onQueuedBytesChange?: (delta: number) => void;
  onFlush?: (durationMs: number, bytes: number) => void;
}

/**
 * Micro-batches CRDT updates per document (default 150 ms) using Y.mergeUpdates,
 * retries failed Postgres inserts with exponential backoff without dropping queued bytes,
 * and throttles documents.updated_at updates to once per 10 s.
 */
export class PersistenceQueue {
  private readonly docId: string;
  private readonly docStore: DocStore;
  private readonly logger: Logger;
  private readonly batchWindowMs: number;
  private readonly touchThrottleMs: number;
  private readonly onQueuedBytesChange?: (delta: number) => void;
  private readonly onFlush?: (durationMs: number, bytes: number) => void;

  private pendingUpdates: Uint8Array[] = [];
  private pendingBytes = 0;
  private lastUserId: string | undefined;
  private flushTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private retryAttempt = 0;
  private flushingPromise: Promise<void> | null = null;
  private lastTouchAt = 0;
  private disposed = false;

  constructor(options: PersistenceQueueOptions) {
    this.docId = options.docId;
    this.docStore = options.docStore;
    this.logger = options.logger;
    this.batchWindowMs = options.batchWindowMs ?? 150;
    this.touchThrottleMs = options.touchThrottleMs ?? 10_000;
    this.onQueuedBytesChange = options.onQueuedBytesChange;
    this.onFlush = options.onFlush;
  }

  getQueuedBytes(): number {
    return this.pendingBytes;
  }

  enqueue(update: Uint8Array, userId?: string): void {
    if (this.disposed) return;
    this.pendingUpdates.push(update);
    this.pendingBytes += update.byteLength;
    this.onQueuedBytesChange?.(update.byteLength);
    if (userId) {
      this.lastUserId = userId;
    }

    if (!this.flushTimer && !this.retryTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        void this.flush();
      }, this.batchWindowMs);
    }
  }

  async flush(): Promise<void> {
    if (this.flushingPromise) {
      // Join the in-flight write. If it failed it has already scheduled a backed-off retry;
      // re-flushing here would hammer a struggling database and defeat that backoff.
      await this.flushingPromise;
      if (this.pendingUpdates.length > 0 && !this.disposed && !this.retryTimer) {
        await this.flush();
      }
      return;
    }

    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    if (this.pendingUpdates.length === 0) {
      return;
    }

    const batch = this.pendingUpdates;
    const batchBytes = this.pendingBytes;
    const originUser = this.lastUserId;
    this.pendingUpdates = [];
    this.pendingBytes = 0;

    const merged = batch.length === 1 ? batch[0]! : Y.mergeUpdates(batch);
    const startedAt = Date.now();

    const run = async (): Promise<void> => {
      try {
        await this.docStore.append(this.docId, merged, originUser);
        this.retryAttempt = 0;
        this.onQueuedBytesChange?.(-batchBytes);
        this.onFlush?.(Date.now() - startedAt, merged.byteLength);

        const now = Date.now();
        if (this.docStore.touchUpdatedAt && now - this.lastTouchAt >= this.touchThrottleMs) {
          this.lastTouchAt = now;
          await this.docStore.touchUpdatedAt(this.docId).catch((err: unknown) => {
            this.logger.warn({ err, docId: this.docId }, 'Failed to update documents.updated_at');
          });
        }
      } catch (err) {
        // Keep the merged batch in memory and retry with backoff.
        this.pendingUpdates.unshift(merged);
        const delta = merged.byteLength - batchBytes;
        this.pendingBytes += merged.byteLength;
        if (delta !== 0) {
          this.onQueuedBytesChange?.(delta);
        }

        const backoffMs = Math.min(5000, 100 * 2 ** Math.min(this.retryAttempt, 6));
        this.retryAttempt += 1;
        this.logger.error(
          { err, docId: this.docId, retryAttempt: this.retryAttempt, backoffMs },
          'Failed to persist update batch; scheduling retry',
        );

        if (!this.disposed && !this.retryTimer) {
          this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            void this.flush();
          }, backoffMs);
        }
      }
    };

    this.flushingPromise = run().finally(() => {
      this.flushingPromise = null;
    });
    await this.flushingPromise;
  }

  async dispose(): Promise<void> {
    await this.flush();
    this.disposed = true;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}
