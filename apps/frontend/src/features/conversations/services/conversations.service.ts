import type { ApiSuccessResponse } from '@lensvault/shared';
import { apiClient } from '@/lib/api-client';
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

export const CONVERSATIONS_API_ENABLED = true;

export async function listConversations(
  params?: ListConversationsParams,
): Promise<ConversationsListResponse> {
  const response = await apiClient.get<ApiSuccessResponse<ConversationsListResponse>>(
    '/conversations',
    { params },
  );
  return response.data.data;
}

export const fetchConversations = listConversations;

export async function getConversation(
  conversationId: string,
  signal?: AbortSignal,
): Promise<ConversationDetailResponse> {
  const response = await apiClient.get<ApiSuccessResponse<ConversationDetailResponse>>(
    `/conversations/${encodeURIComponent(conversationId)}`,
    { signal },
  );
  return response.data.data;
}

export async function createConversation(
  input: CreateConversationInput = {},
): Promise<ConversationSummary> {
  const response = await apiClient.post<ApiSuccessResponse<ConversationSummary>>(
    '/conversations',
    input,
  );
  return response.data.data;
}

export async function sendConversationMessage({
  conversationId,
  question,
  documentIds,
  topK,
  signal,
}: SendConversationMessageInput): Promise<SendMessageResponse> {
  const response = await apiClient.post<ApiSuccessResponse<SendMessageResponse>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      question,
      ...(documentIds !== undefined ? { documentIds } : {}),
      ...(topK !== undefined ? { topK } : {}),
    },
    { timeout: 60_000, signal },
  );
  return response.data.data;
}

export async function deleteConversation(
  conversationId: string,
): Promise<DeleteConversationResponse> {
  const response = await apiClient.delete<ApiSuccessResponse<DeleteConversationResponse>>(
    `/conversations/${encodeURIComponent(conversationId)}`,
  );
  return response.data.data;
}
