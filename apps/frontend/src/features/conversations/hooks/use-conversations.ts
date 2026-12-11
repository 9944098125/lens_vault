'use client';

import { ErrorCode } from '@lensvault/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClientApiError } from '@/lib/api-client';
import {
  CONVERSATIONS_API_ENABLED,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  sendConversationMessage,
} from '../services/conversations.service';
import type {
  ConversationDetailResponse,
  ConversationSummary,
  ConversationsListResponse,
  CreateConversationInput,
  DeleteConversationResponse,
  ListConversationsParams,
  SendConversationMessageInput,
  SendMessageResponse,
} from '../types/conversation.types';

export const conversationQueryKeys = {
  all: ['conversations'] as const,
  list: (params?: ListConversationsParams) =>
    params
      ? ([...conversationQueryKeys.all, 'list', params] as const)
      : ([...conversationQueryKeys.all, 'list'] as const),
  detail: (conversationId: string) =>
    [...conversationQueryKeys.all, 'detail', conversationId] as const,
};

export function useConversations(params?: ListConversationsParams) {
  return useQuery<ConversationsListResponse, ClientApiError>({
    queryKey: conversationQueryKeys.list(params),
    queryFn: () => listConversations(params),
    enabled: CONVERSATIONS_API_ENABLED,
    meta: { silentError: true },
  });
}

export function useConversationDetail(conversationId: string | null) {
  return useQuery<ConversationDetailResponse, ClientApiError>({
    queryKey: conversationQueryKeys.detail(conversationId ?? ''),
    queryFn: ({ signal }) => {
      if (!conversationId) {
        throw new ClientApiError({
          message: 'Conversation ID is required.',
          statusCode: 400,
          code: ErrorCode.BAD_REQUEST,
        });
      }
      return getConversation(conversationId, signal);
    },
    enabled: Boolean(conversationId) && CONVERSATIONS_API_ENABLED,
    meta: { silentError: true },
  });
}

export function useCreateConversation() {
  const queryClient = useQueryClient();

  return useMutation<ConversationSummary, ClientApiError, CreateConversationInput | undefined>({
    mutationFn: (input) => createConversation(input ?? {}),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: conversationQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    meta: { silentError: true },
  });
}

export function useSendConversationMessage() {
  const queryClient = useQueryClient();

  return useMutation<SendMessageResponse, ClientApiError, SendConversationMessageInput>({
    mutationFn: (input) => sendConversationMessage(input),
    onSettled: async (_data, _error, variables) => {
      // Refresh both on success and on failure (failed generation preserves the user message).
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: conversationQueryKeys.detail(variables.conversationId),
        }),
        queryClient.invalidateQueries({ queryKey: conversationQueryKeys.all }),
      ]);
    },
    meta: { silentError: true },
  });
}

export function useDeleteConversation() {
  const queryClient = useQueryClient();

  return useMutation<DeleteConversationResponse, ClientApiError, string>({
    mutationFn: (conversationId) => deleteConversation(conversationId),
    onSuccess: async (_data, conversationId) => {
      queryClient.removeQueries({ queryKey: conversationQueryKeys.detail(conversationId) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: conversationQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    meta: { silentError: true },
  });
}
