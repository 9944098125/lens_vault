import { retrievalSearchBodySchema } from '@lensvault/shared';
import { Router, type Router as ExpressRouter } from 'express';
import {
  authenticate,
  createEndpointRateLimiter,
  csrfProtection,
  validateRequest,
} from '../../common/middlewares/index.js';
import { createRetrievalController } from './retrieval.controller.js';
import { type RetrievalService, retrievalService } from './retrieval-service.js';

export interface RetrievalRouterOptions {
  service?: RetrievalService;
  searchRateLimit?: number;
}

export function createRetrievalRouter(options: RetrievalRouterOptions = {}): ExpressRouter {
  const router = Router();
  const controller = createRetrievalController(options.service ?? retrievalService);
  const retrievalLimiter = createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: options.searchRateLimit ?? 60,
    keyByUser: true,
    message: 'Too many retrieval requests. Please try again later.',
  });

  router.use(authenticate);
  router.use(csrfProtection());

  router.post(
    '/search',
    retrievalLimiter,
    validateRequest({ body: retrievalSearchBodySchema }),
    controller.search,
  );

  return router;
}
