'use client';

import type { AuthenticatedUser, LoginRequest, SignupRequest } from '@lensvault/shared';
import { useQueryClient } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { createContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import {
  authQueryKeys,
  clearSessionHint,
  hasSessionHint,
  subscribeSessionHint,
  useCurrentUser,
  useLogin,
  useLogout,
  useLogoutAll,
  useRefreshSession,
  useSignup,
} from '@/features/auth/hooks/use-auth-queries';
import { setSessionExpiredHandler } from '@/lib/api-client';

const PUBLIC_UNAUTHENTICATED_ROUTES = new Set(['/', '/login', '/signup']);
const getServerSessionHint = () => false;

export interface AuthContextValue {
  user: AuthenticatedUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isError: boolean;
  signup: (payload: SignupRequest) => Promise<AuthenticatedUser>;
  login: (payload: LoginRequest) => Promise<AuthenticatedUser>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refreshSession: () => Promise<AuthenticatedUser>;
  refetchUser: () => Promise<unknown>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const sessionHintActive = useSyncExternalStore(
    subscribeSessionHint,
    hasSessionHint,
    getServerSessionHint,
  );

  const isPublicRoute = pathname !== null && PUBLIC_UNAUTHENTICATED_ROUTES.has(pathname);
  // Skip automatic /auth/me polling on public/auth routes unless a prior session hint exists.
  const shouldFetchCurrentUser = !isPublicRoute || sessionHintActive;

  const currentUserQuery = useCurrentUser({ enabled: shouldFetchCurrentUser });
  const signupMutation = useSignup();
  const loginMutation = useLogin();
  const logoutMutation = useLogout();
  const logoutAllMutation = useLogoutAll();
  const refreshMutation = useRefreshSession();

  useEffect(() => {
    setSessionExpiredHandler(() => {
      clearSessionHint();
      queryClient.setQueryData(authQueryKeys.currentUser, null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth' && query.queryKey[0] !== 'health',
      });
    });
    return () => {
      setSessionExpiredHandler(null);
    };
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(() => {
    const user = currentUserQuery.data ?? null;
    return {
      user,
      isAuthenticated: Boolean(user),
      isLoading: shouldFetchCurrentUser ? currentUserQuery.isLoading : false,
      isError: shouldFetchCurrentUser ? currentUserQuery.isError : false,
      signup: (payload) => signupMutation.mutateAsync(payload),
      login: (payload) => loginMutation.mutateAsync(payload),
      logout: async () => {
        await logoutMutation.mutateAsync();
      },
      logoutAll: async () => {
        await logoutAllMutation.mutateAsync();
      },
      refreshSession: () => refreshMutation.mutateAsync(),
      refetchUser: () => currentUserQuery.refetch(),
    };
  }, [
    currentUserQuery,
    loginMutation,
    logoutAllMutation,
    logoutMutation,
    refreshMutation,
    shouldFetchCurrentUser,
    signupMutation,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
