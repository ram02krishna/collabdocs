import { describe, expect, it } from 'vitest';
import { CollabProvider, type CollabStatus } from '../provider';

describe('CollabProvider (Phase 4 local-first)', () => {
  it('initializes Y.Doc content XmlFragment and Awareness, and emits status transitions', () => {
    const provider = new CollabProvider({
      docId: 'doc-1',
      user: { id: 'user-1', name: 'Alice' },
      enableIndexedDb: false,
    });

    const statuses: CollabStatus[] = [];
    provider.on('status', (s) => statuses.push(s));

    expect(provider.status).toBe('offline');
    expect(provider.doc.getXmlFragment('content')).toBeDefined();
    expect(provider.awareness.getLocalState()?.user).toMatchObject({
      id: 'user-1',
      name: 'Alice',
    });

    provider.connect();
    expect(statuses).toEqual(['connecting', 'offline']);

    provider.destroy();
  });
});
