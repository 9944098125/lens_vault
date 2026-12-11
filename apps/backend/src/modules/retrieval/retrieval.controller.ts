import { retrievalSearchBodySchema } from '@lensvault/shared';
import type { Request, RequestHandler, Response } from 'express';
import { sendSuccess } from '../../common/utils/api-response.js';
import { asyncHandler } from '../../common/utils/async-handler.js';
import { resolveAuthenticatedOwnerId } from '../../integrations/database/ownership.js';
import { type RetrievalService, retrievalService } from './retrieval-service.js';

export interface RetrievalController {
  search: RequestHandler;
}

export function createRetrievalController(
  service: RetrievalService = retrievalService,
): RetrievalController {
  return {
    search: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const body = retrievalSearchBodySchema.parse(req.body);

      const result = await service.retrieveRelevantChunks({
        ownerId,
        query: body.query,
        documentIds: body.documentIds,
        topK: body.topK,
        minScore: body.minScore,
      });

      sendSuccess(res, result);
    }),
  };
}
