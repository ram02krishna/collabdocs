import { describe, expect, it, vi } from 'vitest';
import { CollabProvider, computeReconnectDelayMs, type CollabStatus } from '../provider';

describe('CollabProvider (Phase 5)', () => {
  it('initializes Y.Doc content XmlFragment and Awareness, and tracks ticket fetch failure to offline', async () => {
    const fetchTicket = vi.fn().mockRejectedValue(new Error('offline'));
    const provider = new CollabProvider({
      docId: 'doc-1',
      user: { id: 'user-1', name: 'Alice' },
      enableIndexedDb: false,
      fetchTicket,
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
    await new Promise((resolve) => setTimeout(resolve, 20));
    provider.disconnect();
    expect(statuses.slice(0, 2)).toEqual(['connecting', 'offline']);
    expect(fetchTicket).toHaveBeenCalledWith('doc-1');

    provider.destroy();
  });

  it('computes bounded exponential backoff with full jitter', () => {
    expect(computeReconnectDelayMs(0, () => 0.5)).toBe(250);
    expect(computeReconnectDelayMs(1, () => 1)).toBe(1000);
    expect(computeReconnectDelayMs(10, () => 0.999)).toBeLessThanOrEqual(30_000);
  });
});
