import { z } from 'zod';
import {
  MAX_QA_QUESTION_LENGTH,
  MAX_RETRIEVAL_DOCUMENT_IDS,
  MAX_RETRIEVAL_TOP_K,
} from '../constants/index.js';
import { objectIdSchema } from './common.js';

export const qaAnswerBodySchema = z.object({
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

export type QaAnswerBodyInput = z.infer<typeof qaAnswerBodySchema>;
