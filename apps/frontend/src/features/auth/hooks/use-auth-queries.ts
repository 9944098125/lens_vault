'use client';

import type { AuthenticatedUser, LoginRequest, SignupRequest } from '@lensvault/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClientApiError } from '@/lib/api-client';
import * as authService from '@/services/auth.service';

export const authQueryKeys = {
  currentUser: ['auth', 'me'] as const,
};

export function useCurrentUser() {
  return useQuery<AuthenticatedUser | null, ClientApiError>({
    queryKey: authQueryKeys.currentUser,
    queryFn: async () => {
      try {
        return await authService.getCurrentUser();
      } catch (error) {
        if (error instanceof ClientApiError && error.statusCode === 401) {
          return null;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 60 * 1000,
    meta: { silentError: true },
  });
}

export function useSignup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: SignupRequest) => authService.signup(payload),
    onSuccess: (user) => {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth' && query.queryKey[0] !== 'health',
      });
      queryClient.setQueryData(authQueryKeys.currentUser, user);
    },
    meta: { silentError: true },
  });
}

export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: LoginRequest) => authService.login(payload),
    onSuccess: (user) => {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth' && query.queryKey[0] !== 'health',
      });
      queryClient.setQueryData(authQueryKeys.currentUser, user);
    },
    meta: { silentError: true },
  });
}

export function useRefreshSession() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => authService.refreshSession(),
    onSuccess: (user) => {
      queryClient.setQueryData(authQueryKeys.currentUser, user);
    },
    meta: { silentError: true },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => authService.logout(),
    onSuccess: () => {
      queryClient.setQueryData(authQueryKeys.currentUser, null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      });
    },
    meta: { silentError: true },
  });
}

export function useLogoutAll() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => authService.logoutAll(),
    onSuccess: () => {
      queryClient.setQueryData(authQueryKeys.currentUser, null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      });
    },
    meta: { silentError: true },
  });
}
