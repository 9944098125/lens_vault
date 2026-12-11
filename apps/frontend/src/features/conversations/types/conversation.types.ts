import type {
  ConversationDetailResponse,
  ConversationSummary,
  DeleteConversationResponse,
  PaginatedResponse,
  SendMessageResponse,
} from '@lensvault/shared';

export type {
  ConversationDetailResponse,
  ConversationSummary,
  DeleteConversationResponse,
  SendMessageResponse,
};

export type ConversationsListResponse = PaginatedResponse<ConversationSummary>;

export interface ListConversationsParams {
  page?: number;
  limit?: number;
  search?: string;
}

export interface CreateConversationInput {
  title?: string;
  documentIds?: string[];
}

export interface SendConversationMessageInput {
  conversationId: string;
  question: string;
  documentIds?: string[];
  topK?: number;
  signal?: AbortSignal;
}
