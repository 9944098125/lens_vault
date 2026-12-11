import {
  conversationIdParamSchema,
  createConversationBodySchema,
  listConversationsQuerySchema,
  sendConversationMessageBodySchema,
} from '@lensvault/shared';
import type { Request, RequestHandler, Response } from 'express';
import { sendSuccess } from '../../common/utils/api-response.js';
import { asyncHandler } from '../../common/utils/async-handler.js';
import { resolveAuthenticatedOwnerId } from '../../integrations/database/ownership.js';
import { type ConversationService, conversationService } from './conversation.service.js';

export interface ConversationController {
  create: RequestHandler;
  list: RequestHandler;
  getById: RequestHandler;
  sendMessage: RequestHandler;
  remove: RequestHandler;
}

export function createConversationController(
  service: ConversationService = conversationService,
): ConversationController {
  return {
    create: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const body = createConversationBodySchema.parse(req.body ?? {});

      const conversation = await service.createConversation({
        ownerId,
        title: body.title,
        documentIds: body.documentIds,
      });

      sendSuccess(res, conversation, {
        statusCode: 201,
        message: 'Conversation created successfully',
      });
    }),

    list: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const query = listConversationsQuerySchema.parse(req.query);
      const result = await service.listConversations(ownerId, query);
      sendSuccess(res, result);
    }),

    getById: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const { conversationId } = conversationIdParamSchema.parse(req.params);
      const result = await service.getConversationById(ownerId, conversationId);
      sendSuccess(res, result);
    }),

    sendMessage: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const { conversationId } = conversationIdParamSchema.parse(req.params);
      const body = sendConversationMessageBodySchema.parse(req.body);

      const result = await service.sendMessage({
        ownerId,
        conversationId,
        question: body.question,
        documentIds: body.documentIds,
        topK: body.topK,
      });

      sendSuccess(res, result, {
        statusCode: 201,
        message: 'Answer generated and saved',
      });
    }),

    remove: asyncHandler(async (req: Request, res: Response): Promise<void> => {
      const ownerId = resolveAuthenticatedOwnerId(req);
      const { conversationId } = conversationIdParamSchema.parse(req.params);
      const result = await service.deleteConversation(ownerId, conversationId);
      sendSuccess(res, result, { message: 'Conversation deleted successfully' });
    }),
  };
}
