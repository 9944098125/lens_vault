import { Router, type Router as ExpressRouter } from 'express';
import {
  authenticate,
  createEndpointRateLimiter,
  csrfProtection,
} from '../../common/middlewares/index.js';
import { createDocumentController } from './document.controller.js';
import {
  createDocumentUploadMiddleware,
  type DocumentUploadMiddlewareOptions,
} from './document-upload.middleware.js';
import { type DocumentService, documentService } from './document.service.js';

export interface DocumentsRouterOptions extends DocumentUploadMiddlewareOptions {
  service?: DocumentService;
  uploadRateLimit?: number;
  processingRateLimit?: number;
}

export function createDocumentsRouter(options: DocumentsRouterOptions = {}): ExpressRouter {
  const router = Router();
  const controller = createDocumentController(options.service ?? documentService);
  const uploadMiddleware = createDocumentUploadMiddleware({
    tempDir: options.tempDir,
    maxFileSizeBytes: options.maxFileSizeBytes,
  });
  const uploadRateLimiter = createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: options.uploadRateLimit ?? 30,
    keyByUser: true,
    message: 'Too many document upload attempts. Please try again later.',
  });
  const processingRateLimiter = createEndpointRateLimiter({
    windowMs: 15 * 60 * 1000,
    limit: options.processingRateLimit ?? 40,
    keyByUser: true,
    message: 'Too many document processing requests. Please try again later.',
  });

  router.use(authenticate);
  router.use(csrfProtection());

  router.get('/', controller.list);
  router.get('/:documentId', controller.getById);
  router.post('/', uploadRateLimiter, uploadMiddleware, controller.upload);
  router.post('/:documentId/extract', processingRateLimiter, controller.extract);
  router.post('/:documentId/chunk', processingRateLimiter, controller.chunk);
  router.post('/:documentId/embed', processingRateLimiter, controller.embed);
  router.delete('/:documentId', controller.remove);

  return router;
}
