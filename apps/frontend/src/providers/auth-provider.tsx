'use client';

import type { AuthenticatedUser, LoginRequest, SignupRequest } from '@lensvault/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useEffect, useMemo, type ReactNode } from 'react';
import {
  authQueryKeys,
  useCurrentUser,
  useLogin,
  useLogout,
  useLogoutAll,
  useRefreshSession,
  useSignup,
} from '@/features/auth/hooks/use-auth-queries';
import { setSessionExpiredHandler } from '@/lib/api-client';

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
  const currentUserQuery = useCurrentUser();
  const signupMutation = useSignup();
  const loginMutation = useLogin();
  const logoutMutation = useLogout();
  const logoutAllMutation = useLogoutAll();
  const refreshMutation = useRefreshSession();

  useEffect(() => {
    setSessionExpiredHandler(() => {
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
      isLoading: currentUserQuery.isPending,
      isError: currentUserQuery.isError,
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
    signupMutation,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
