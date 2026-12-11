import type { RequestHandler } from 'express';
import { createEndpointRateLimiter } from '../../common/middlewares/rate-limiter.js';

export function createLoginRateLimiter(limit = 10): RequestHandler {
  return createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit,
    skipSuccessfulRequests: true,
    message: 'Too many login attempts. Please try again later.',
  });
}

export function createSignupRateLimiter(limit = 15): RequestHandler {
  return createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit,
    message: 'Too many signup attempts. Please try again later.',
  });
}

export function createRefreshRateLimiter(limit = 30): RequestHandler {
  return createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit,
    message: 'Too many session refresh attempts. Please try again later.',
  });
}
