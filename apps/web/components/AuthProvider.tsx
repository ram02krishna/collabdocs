'use client';

import { PUBLIC_ROUTES } from '@/lib/site';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react';
import { api, ApiClientError, setAccessToken, type ApiUser, type OtpInitResponse } from '@/lib/api';
import { loginUrl } from '@/lib/nav';

interface AuthContextValue {
  user: ApiUser | null;
  isLoading: boolean;
  login: (input: { email: string; password: string }) => Promise<ApiUser>;
  register: (input: { email: string; name: string; password: string }) => Promise<OtpInitResponse>;
  verifyRegisterOtp: (input: { email: string; code: string }) => Promise<ApiUser>;
  loginWithGoogle: (credential: string) => Promise<ApiUser>;
  setUser: (user: ApiUser) => void;
  logout: () => Promise<void>;
  refetchUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const isPublic = PUBLIC_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
  const isAuthEntry = ['/signin', '/register', '/forgot-password'].includes(pathname);
  const shouldLoadUser = !isAuthEntry;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      const res = await api.me();
      return res.user;
    },
    retry: false,
    enabled: shouldLoadUser,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!isPublic && error instanceof ApiClientError && error.status === 401) {
      // Preserve where the user was heading so login can send them back (e.g. share links).
      router.replace(loginUrl(`${window.location.pathname}${window.location.search}`));
    }
  }, [error, isPublic, router]);

  const login = useCallback(
    async (input: { email: string; password: string }) => {
      const res = await api.login(input);
      if (res.accessToken) setAccessToken(res.accessToken);
      queryClient.setQueryData(['auth', 'me'], res.user);
      return res.user;
    },
    [queryClient],
  );

  const register = useCallback(async (input: { email: string; name: string; password: string }) => {
    return api.register(input);
  }, []);

  const verifyRegisterOtp = useCallback(
    async (input: { email: string; code: string }) => {
      const res = await api.verifyRegisterOtp(input);
      if (res.accessToken) setAccessToken(res.accessToken);
      queryClient.setQueryData(['auth', 'me'], res.user);
      return res.user;
    },
    [queryClient],
  );

  const loginWithGoogle = useCallback(
    async (credential: string) => {
      const res = await api.googleAuth({ credential });
      if (res.accessToken) setAccessToken(res.accessToken);
      queryClient.setQueryData(['auth', 'me'], res.user);
      return res.user;
    },
    [queryClient],
  );

  const setUser = useCallback(
    (nextUser: ApiUser) => {
      queryClient.setQueryData(['auth', 'me'], nextUser);
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Always complete local sign-out even if the API server is temporarily unreachable.
    } finally {
      setAccessToken(null);
      queryClient.clear();
      router.replace('/signin');
    }
  }, [queryClient, router]);

  const refetchUser = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return (
    <AuthContext.Provider
      value={{
        user: data ?? null,
        isLoading: shouldLoadUser && isLoading,
        login,
        register,
        verifyRegisterOtp,
        loginWithGoogle,
        setUser,
        logout,
        refetchUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
