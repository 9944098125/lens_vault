import { qaAnswerBodySchema } from '@lensvault/shared';
import { Router, type Router as ExpressRouter } from 'express';
import {
  authenticate,
  createEndpointRateLimiter,
  csrfProtection,
  validateRequest,
} from '../../common/middlewares/index.js';
import { createQaController } from './qa.controller.js';
import { type QaService, qaService } from './qa-service.js';

export interface QaRouterOptions {
  service?: QaService;
  rateLimit?: number;
}

export function createQaRouter(options: QaRouterOptions = {}): ExpressRouter {
  const router = Router();
  const controller = createQaController(options.service ?? qaService);
  const qaLimiter = createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: options.rateLimit ?? 30,
    keyByUser: true,
    message: 'Too many question-answering requests. Please try again later.',
  });

  router.use(authenticate);
  router.use(csrfProtection());

  router.post(
    '/answer',
    qaLimiter,
    validateRequest({ body: qaAnswerBodySchema }),
    controller.answer,
  );

  return router;
}
