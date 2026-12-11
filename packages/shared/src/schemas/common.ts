import { z } from 'zod';
import {
  DEFAULT_PAGINATION_LIMIT,
  DEFAULT_PAGINATION_PAGE,
  MAX_PAGINATION_LIMIT,
} from '../constants/index.js';
import { ErrorCode } from '../enums/index.js';

export const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Invalid MongoDB ObjectId format');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(DEFAULT_PAGINATION_PAGE),
  limit: z.coerce.number().int().min(1).max(MAX_PAGINATION_LIMIT).default(DEFAULT_PAGINATION_LIMIT),
});

export const apiErrorDetailSchema = z.object({
  field: z.string().optional(),
  message: z.string().min(1),
  code: z.string().optional(),
});

export const apiErrorPayloadSchema = z.object({
  code: z.enum(ErrorCode),
  message: z.string().min(1),
  details: z.array(apiErrorDetailSchema).optional(),
  requestId: z.string().optional(),
});

export const apiErrorResponseSchema = z.object({
  success: z.literal(false),
  error: apiErrorPayloadSchema,
});

export const healthCheckDataSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string().min(1),
  version: z.string().min(1),
  timestamp: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  database: z.object({
    status: z.enum(['connected', 'disconnected', 'connecting', 'disconnecting']),
  }),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
