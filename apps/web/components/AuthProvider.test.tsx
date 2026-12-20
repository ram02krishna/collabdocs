// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { api, ApiClientError, apiRequest } from '@/lib/api';
import { AuthProvider, useAuth } from './AuthProvider';

const replaceMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/login',
}));

function LogoutTrigger() {
  const { logout } = useAuth();
  return (
    <button type="button" onClick={() => void logout()}>
      Sign out
    </button>
  );
}

describe('apiRequest and AuthProvider logout resilience', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    replaceMock.mockReset();
  });

  it('converts fetch TypeError into ApiClientError with NETWORK_ERROR code', async () => {
    const failingFetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    await expect(
      apiRequest('/api/auth/logout', {
        method: 'POST',
        schema: z.undefined(),
        fetchImpl: failingFetch,
        baseUrl: 'http://localhost:4000',
      }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 0,
      code: 'NETWORK_ERROR',
    } satisfies Partial<ApiClientError>);
  });

  it('clears cache and redirects to /login even if api.logout fails', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['auth', 'me'], { id: 'u1', name: 'Ada', email: 'ada@example.com' });
    vi.spyOn(api, 'logout').mockRejectedValueOnce(
      new ApiClientError('Cannot reach API server', 0, 'NETWORK_ERROR'),
    );

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LogoutTrigger />
        </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/login');
    });
    expect(queryClient.getQueryData(['auth', 'me'])).toBeUndefined();
  });
});
