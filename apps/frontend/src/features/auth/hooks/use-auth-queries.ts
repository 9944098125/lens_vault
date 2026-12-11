'use client';

import type { AuthenticatedUser, LoginRequest, SignupRequest } from '@lensvault/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClientApiError } from '@/lib/api-client';
import * as authService from '@/services/auth.service';

const SESSION_HINT_STORAGE_KEY = 'lensvault.has_session';
const sessionHintListeners = new Set<() => void>();

function notifySessionHintChange(): void {
  for (const listener of sessionHintListeners) {
    listener();
  }
}

export function subscribeSessionHint(listener: () => void): () => void {
  sessionHintListeners.add(listener);

  if (typeof window === 'undefined') {
    return () => {
      sessionHintListeners.delete(listener);
    };
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SESSION_HINT_STORAGE_KEY) {
      listener();
    }
  };

  window.addEventListener('storage', handleStorage);
  return () => {
    sessionHintListeners.delete(listener);
    window.removeEventListener('storage', handleStorage);
  };
}

export function hasSessionHint(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(SESSION_HINT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markSessionActive(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(SESSION_HINT_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors in restricted browser contexts.
  }
  notifySessionHintChange();
}

export function clearSessionHint(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(SESSION_HINT_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted browser contexts.
  }
  notifySessionHintChange();
}

export const authQueryKeys = {
  currentUser: ['auth', 'me'] as const,
};

export interface UseCurrentUserOptions {
  enabled?: boolean;
}

export function useCurrentUser(options: UseCurrentUserOptions = {}) {
  const { enabled = true } = options;

  return useQuery<AuthenticatedUser | null, ClientApiError>({
    queryKey: authQueryKeys.currentUser,
    queryFn: async () => {
      try {
        const user = await authService.getCurrentUser();
        markSessionActive();
        return user;
      } catch (error) {
        if (error instanceof ClientApiError && error.statusCode === 401) {
          clearSessionHint();
          return null;
        }
        throw error;
      }
    },
    enabled,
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
      markSessionActive();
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
      markSessionActive();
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
      markSessionActive();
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
      clearSessionHint();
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
      clearSessionHint();
      queryClient.setQueryData(authQueryKeys.currentUser, null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      });
    },
    meta: { silentError: true },
  });
}
