import { Router, type Router as ExpressRouter } from 'express';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import {
  createConversationsRouter,
  type ConversationsRouterOptions,
} from '../modules/conversations/conversation.routes.js';
import {
  createDocumentsRouter,
  type DocumentsRouterOptions,
} from '../modules/documents/document.routes.js';
import { healthRouter } from '../modules/health/health.routes.js';
import { createQaRouter, type QaRouterOptions } from '../modules/qa/qa.routes.js';
import {
  createRetrievalRouter,
  type RetrievalRouterOptions,
} from '../modules/retrieval/retrieval.routes.js';

export interface V1RouterOptions {
  documents?: DocumentsRouterOptions;
  retrieval?: RetrievalRouterOptions;
  qa?: QaRouterOptions;
  conversations?: ConversationsRouterOptions;
}

export function createV1Router(options: V1RouterOptions = {}): ExpressRouter {
  const router = Router();

  router.use('/health', healthRouter);
  router.use('/auth', createAuthRouter());
  router.use('/documents', createDocumentsRouter(options.documents));
  router.use('/retrieval', createRetrievalRouter(options.retrieval));
  router.use('/qa', createQaRouter(options.qa));
  router.use('/conversations', createConversationsRouter(options.conversations));

  return router;
}
