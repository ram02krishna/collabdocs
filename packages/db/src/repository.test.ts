import { describe, expect, it, vi } from 'vitest';
import type { Database } from './client.js';
import { getEffectiveRole, loadDocState, PostgresDocStore } from './repository.js';

describe('@collabdocs/db Prisma repository helpers', () => {
  it('resolves document role with explicit doc permission overriding workspace role', async () => {
    const db = {
      document: {
        findUnique: vi.fn(async () => ({
          id: 'doc-1',
          workspaceId: 'ws-1',
          deletedAt: null,
        })),
      },
      docPermission: {
        findUnique: vi.fn(async () => ({ role: 'viewer' })),
      },
      workspaceMember: {
        findUnique: vi.fn(async () => ({ role: 'owner' })),
      },
    } as unknown as Database;

    await expect(getEffectiveRole(db, 'user-1', 'doc-1')).resolves.toBe('viewer');
    expect(db.workspaceMember.findUnique).not.toHaveBeenCalled();
  });

  it('falls back to workspace membership when no explicit doc permission exists', async () => {
    const db = {
      document: {
        findUnique: vi.fn(async () => ({
          id: 'doc-1',
          workspaceId: 'ws-1',
          deletedAt: null,
        })),
      },
      docPermission: {
        findUnique: vi.fn(async () => null),
      },
      workspaceMember: {
        findUnique: vi.fn(async () => ({ role: 'editor' })),
      },
    } as unknown as Database;

    await expect(getEffectiveRole(db, 'user-1', 'doc-1')).resolves.toBe('editor');
  });

  it('loads snapshot and ordered updates inside a repeatable-read transaction', async () => {
    const snapshotBytes = new Uint8Array([1, 2]);
    const updateBytes = new Uint8Array([3, 4]);
    const tx = {
      docSnapshot: {
        findUnique: vi.fn(async () => ({ state: snapshotBytes })),
      },
      docUpdate: {
        findMany: vi.fn(async () => [{ update: updateBytes }]),
      },
    };
    const db = {
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as Database;

    const state = await loadDocState(db, 'doc-1');
    expect(state).toEqual({ snapshot: snapshotBytes, updates: [updateBytes] });

    const store = new PostgresDocStore(db);
    await expect(store.load('doc-1')).resolves.toEqual({
      snapshot: snapshotBytes,
      updates: [updateBytes],
    });
  });
});
