import { z } from 'zod';
import {
  MAX_RETRIEVAL_DOCUMENT_IDS,
  MAX_RETRIEVAL_QUERY_LENGTH,
  MAX_RETRIEVAL_TOP_K,
} from '../constants/index.js';
import { objectIdSchema } from './common.js';

export const retrievalSearchBodySchema = z.object({
  query: z
    .string()
    .trim()
    .min(1, 'Search query is required')
    .max(
      MAX_RETRIEVAL_QUERY_LENGTH,
      `Search query cannot exceed ${MAX_RETRIEVAL_QUERY_LENGTH} characters`,
    ),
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
  minScore: z.coerce.number().min(0).max(1).optional(),
});

export type RetrievalSearchBodyInput = z.infer<typeof retrievalSearchBodySchema>;
