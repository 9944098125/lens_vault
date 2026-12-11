import { ErrorCode, type ApiErrorResponse } from '@lensvault/shared';
import type { RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS } from '../constants/index.js';

export interface EndpointRateLimiterOptions {
  windowMs?: number;
  limit: number;
  message: string;
  keyByUser?: boolean;
  skipSuccessfulRequests?: boolean;
}

/**
 * Shared rate-limiter factory using express-rate-limit's in-memory store (multi-instance
 * deployments should plug in a shared store such as Redis). Preserves requestId in 429 payloads.
 */
export function createEndpointRateLimiter(options: EndpointRateLimiterOptions): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs ?? RATE_LIMIT_WINDOW_MS,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: options.skipSuccessfulRequests ?? false,
    keyGenerator: (req) => {
      if (options.keyByUser && req.user?.id) {
        return `user:${req.user.id}`;
      }
      return ipKeyGenerator(req.ip ?? '127.0.0.1');
    },
    handler: (req, res) => {
      const payload: ApiErrorResponse = {
        success: false,
        error: {
          code: ErrorCode.RATE_LIMIT_EXCEEDED,
          message: options.message,
          ...(req.requestId ? { requestId: req.requestId } : {}),
        },
      };
      res.status(429).json(payload);
    },
  });
}

export const apiRateLimiter: RequestHandler = createEndpointRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  limit: RATE_LIMIT_MAX_REQUESTS,
  message: 'Too many requests. Please try again later.',
});
