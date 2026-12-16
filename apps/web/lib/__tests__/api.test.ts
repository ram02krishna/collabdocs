import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiClientError, apiRequest } from '../api';

describe('apiRequest refresh-on-401 logic', () => {
  it('refreshes transparently on 401 and retries the original request once', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      // Initial request -> 401
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // Refresh endpoint -> 200
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ user: { id: 'u1', email: 'a@b.com', name: 'A' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // Retried request -> 200
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const data = await apiRequest('/api/docs', {
      schema: z.object({ ok: z.boolean() }),
      fetchImpl: fetchMock,
      baseUrl: 'http://localhost:4000',
    });

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost:4000/api/auth/refresh');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('include');
    expect(
      (fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>)['X-Requested-With'],
    ).toBe('XMLHttpRequest');
  });

  it('throws ApiClientError when refresh fails without looping', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 401 }));

    await expect(
      apiRequest('/api/docs', {
        schema: z.object({ ok: z.boolean() }),
        fetchImpl: fetchMock,
        baseUrl: 'http://localhost:4000',
      }),
    ).rejects.toBeInstanceOf(ApiClientError);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
