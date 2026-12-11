import {
  documentIdParamSchema,
  documentsListQuerySchema,
  uploadDocumentBodySchema,
} from '@lensvault/shared';
import type { Request, RequestHandler, Response } from 'express';
import { ValidationError } from '../../common/errors/app-error.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { asyncHandler } from '../../common/utils/async-handler.js';
import { resolveAuthenticatedOwnerId } from '../../integrations/database/ownership.js';
import { cleanupTempFile } from './document-upload.middleware.js';
import { type DocumentService, documentService } from './document.service.js';

export interface DocumentController {
  upload: RequestHandler;
  list: RequestHandler;
  getById: RequestHandler;
  remove: RequestHandler;
  extract: RequestHandler;
  chunk: RequestHandler;
  embed: RequestHandler;
}

export function createDocumentController(
  service: DocumentService = documentService,
): DocumentController {
  return {
    upload: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      try {
        const ownerId = resolveAuthenticatedOwnerId(req);

        if (!req.file) {
          throw new ValidationError('A PDF or DOCX file in multipart field "file" is required');
        }

        const parsedBody = uploadDocumentBodySchema.safeParse(req.body ?? {});
        if (!parsedBody.success) {
          throw new ValidationError(
            'Validation failed',
            parsedBody.error.issues.map((issue) => ({
              field: ['body', ...issue.path].join('.'),
              message: issue.message,
              code: issue.code,
            })),
          );
        }

        const document = await service.uploadDocument({
          ownerId,
          file: req.file,
          title: parsedBody.data.title,
        });

        sendSuccess(res, document, {
          statusCode: 201,
          message: 'Document uploaded successfully',
        });
      } catch (error) {
        await cleanupTempFile(req.file?.path);
        throw error;
      }
    }),

    list: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const query = documentsListQuerySchema.parse(req.query);
      const result = await service.listDocuments(ownerId, query);
      sendSuccess(res, result);
    }),

    getById: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const { documentId } = documentIdParamSchema.parse(req.params);
      const result = await service.getDocumentById(ownerId, documentId);
      sendSuccess(res, result);
    }),

    remove: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const { documentId } = documentIdParamSchema.parse(req.params);
      const result = await service.deleteDocument(ownerId, documentId);
      sendSuccess(res, result, { message: 'Document deleted successfully' });
    }),

    extract: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const { documentId } = documentIdParamSchema.parse(req.params);
      const result = await service.triggerExtraction(ownerId, documentId);
      sendSuccess(res, result, {
        statusCode: 202,
        message: 'Document text extraction queued',
      });
    }),

    chunk: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const { documentId } = documentIdParamSchema.parse(req.params);
      const result = await service.triggerChunking(ownerId, documentId);
      sendSuccess(res, result, {
        statusCode: 202,
        message: 'Document chunking queued',
      });
    }),

    embed: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const { documentId } = documentIdParamSchema.parse(req.params);
      const result = await service.triggerEmbedding(ownerId, documentId);
      sendSuccess(res, result, {
        statusCode: 202,
        message: 'Document embedding generation queued',
      });
    }),
  };
}
