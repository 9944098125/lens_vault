import { createConversationBodySchema, sendConversationMessageBodySchema } from '@lensvault/shared';
import { Router, type Router as ExpressRouter } from 'express';
import {
  authenticate,
  createEndpointRateLimiter,
  csrfProtection,
  validateRequest,
} from '../../common/middlewares/index.js';
import { createConversationController } from './conversation.controller.js';
import { type ConversationService, conversationService } from './conversation.service.js';

export interface ConversationsRouterOptions {
  service?: ConversationService;
  messageRateLimit?: number;
}

export function createConversationsRouter(options: ConversationsRouterOptions = {}): ExpressRouter {
  const router = Router();
  const controller = createConversationController(options.service ?? conversationService);
  const createConversationLimiter = createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    keyByUser: true,
    message: 'Too many conversation creation requests. Please try again later.',
  });
  const sendMessageLimiter = createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: options.messageRateLimit ?? 30,
    keyByUser: true,
    message: 'Too many chat message requests. Please try again later.',
  });

  router.use(authenticate);
  router.use(csrfProtection());

  router.get('/', controller.list);
  router.post(
    '/',
    createConversationLimiter,
    validateRequest({ body: createConversationBodySchema }),
    controller.create,
  );
  router.get('/:conversationId', controller.getById);
  router.post(
    '/:conversationId/messages',
    sendMessageLimiter,
    validateRequest({
      body: sendConversationMessageBodySchema,
    }),
    controller.sendMessage,
  );
  router.delete('/:conversationId', controller.remove);

  return router;
}
