import { z } from 'zod';
import {
  DEFAULT_PAGINATION_LIMIT,
  DEFAULT_PAGINATION_PAGE,
  MAX_PAGINATION_LIMIT,
  MAX_QA_QUESTION_LENGTH,
  MAX_RETRIEVAL_DOCUMENT_IDS,
  MAX_RETRIEVAL_TOP_K,
} from '../constants/index.js';
import { objectIdSchema } from './common.js';

export const conversationIdParamSchema = z.object({
  conversationId: objectIdSchema,
});

export const createConversationBodySchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Conversation title cannot be empty')
    .max(200, 'Conversation title cannot exceed 200 characters')
    .optional(),
  documentIds: z
    .array(objectIdSchema)
    .max(
      MAX_RETRIEVAL_DOCUMENT_IDS,
      `Cannot associate more than ${MAX_RETRIEVAL_DOCUMENT_IDS} documents`,
    )
    .optional(),
});

export const listConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(DEFAULT_PAGINATION_PAGE),
  limit: z.coerce.number().int().min(1).max(MAX_PAGINATION_LIMIT).default(DEFAULT_PAGINATION_LIMIT),
  search: z.string().trim().max(120).optional(),
});

export const sendConversationMessageBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Question is required')
    .max(MAX_QA_QUESTION_LENGTH, `Question cannot exceed ${MAX_QA_QUESTION_LENGTH} characters`),
  documentIds: z
    .array(objectIdSchema)
    .max(
      MAX_RETRIEVAL_DOCUMENT_IDS,
      `Cannot filter by more than ${MAX_RETRIEVAL_DOCUMENT_IDS} documents`,
    )
    .optional(),
  topK: z.coerce
    .number()
    .int()
    .min(1, 'topK must be at least 1')
    .max(MAX_RETRIEVAL_TOP_K, `topK cannot exceed ${MAX_RETRIEVAL_TOP_K}`)
    .optional(),
});

export type ConversationIdParamInput = z.infer<typeof conversationIdParamSchema>;
export type CreateConversationBodyInput = z.infer<typeof createConversationBodySchema>;
export type ListConversationsQueryInput = z.infer<typeof listConversationsQuerySchema>;
export type SendConversationMessageBodyInput = z.infer<typeof sendConversationMessageBodySchema>;
