import type { DocStore } from '@collabdocs/db';

interface MemoryDocRecord {
  snapshot?: Uint8Array;
  updates: Uint8Array[];
  updatedAt: number;
}

export class MemoryDocStore implements DocStore {
  private readonly docs = new Map<string, MemoryDocRecord>();

  async load(docId: string): Promise<{ snapshot?: Uint8Array; updates: Uint8Array[] }> {
    const rec = this.docs.get(docId);
    if (!rec) {
      return { updates: [] };
    }
    return {
      ...(rec.snapshot ? { snapshot: new Uint8Array(rec.snapshot) } : {}),
      updates: rec.updates.map((u) => new Uint8Array(u)),
    };
  }

  async append(docId: string, update: Uint8Array): Promise<void> {
    let rec = this.docs.get(docId);
    if (!rec) {
      rec = { updates: [], updatedAt: Date.now() };
      this.docs.set(docId, rec);
    }
    rec.updates.push(new Uint8Array(update));
  }

  async touchUpdatedAt(docId: string): Promise<void> {
    const rec = this.docs.get(docId);
    if (rec) {
      rec.updatedAt = Date.now();
    }
  }

  setSnapshot(docId: string, snapshot: Uint8Array): void {
    let rec = this.docs.get(docId);
    if (!rec) {
      rec = { updates: [], updatedAt: Date.now() };
      this.docs.set(docId, rec);
    }
    rec.snapshot = new Uint8Array(snapshot);
  }
}
