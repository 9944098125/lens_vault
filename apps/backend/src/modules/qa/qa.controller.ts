import { qaAnswerBodySchema } from '@lensvault/shared';
import type { Request, RequestHandler, Response } from 'express';
import { sendSuccess } from '../../common/utils/api-response.js';
import { asyncHandler } from '../../common/utils/async-handler.js';
import { resolveAuthenticatedOwnerId } from '../../integrations/database/ownership.js';
import { type QaService, qaService } from './qa-service.js';

export interface QaController {
  answer: RequestHandler;
}

export function createQaController(service: QaService = qaService): QaController {
  return {
    answer: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const body = qaAnswerBodySchema.parse(req.body);

      const result = await service.answerQuestion({
        ownerId: ownerId.toString(),
        question: body.question,
        documentIds: body.documentIds,
        topK: body.topK,
      });

      sendSuccess(res, result);
    }),
  };
}
