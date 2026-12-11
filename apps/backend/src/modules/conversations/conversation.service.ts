import {
  type ConversationDetailResponse,
  type ConversationSummary,
  type DeleteConversationResponse,
  type ListConversationsQueryInput,
  MessageRole,
  type PaginatedResponse,
  type SendMessageResponse,
} from '@lensvault/shared';
import type { Types } from 'mongoose';
import { NotFoundError } from '../../common/errors/app-error.js';
import { toObjectId } from '../../common/utils/object-id.js';
import { logger } from '../../config/logger.js';
import type { IMessageCitation } from '../messages/message.model.js';
import { type MessageRepository, messageRepository } from '../messages/message.repository.js';
import { type QaService, qaService } from '../qa/qa-service.js';
import { toChatMessageSummary, toConversationSummary } from './conversation.mapper.js';
import { type ConversationRepository, conversationRepository } from './conversation.repository.js';

const DEFAULT_CONVERSATION_TITLE = 'New Conversation';

export interface ConversationServiceDependencies {
  conversationRepo?: ConversationRepository;
  messageRepo?: MessageRepository;
  qaService?: QaService;
}

function deriveTitleFromQuestion(question: string): string {
  const collapsed = question.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= 72) {
    return collapsed || DEFAULT_CONVERSATION_TITLE;
  }
  return `${collapsed.slice(0, 69).trimEnd()}...`;
}

export class ConversationService {
  private readonly conversationRepo: ConversationRepository;
  private readonly messageRepo: MessageRepository;
  private readonly qaService: QaService;

  constructor(deps: ConversationServiceDependencies = {}) {
    this.conversationRepo = deps.conversationRepo ?? conversationRepository;
    this.messageRepo = deps.messageRepo ?? messageRepository;
    this.qaService = deps.qaService ?? qaService;
  }

  public async createConversation(params: {
    ownerId: Types.ObjectId;
    title?: string;
    documentIds?: string[];
  }): Promise<ConversationSummary> {
    const resolvedTitle = params.title?.trim() || DEFAULT_CONVERSATION_TITLE;
    const uniqueDocIds = params.documentIds
      ? Array.from(new Set(params.documentIds.map((id) => toObjectId(id, 'documentId').toString())))
      : [];

    const created = await this.conversationRepo.create({
      ownerId: params.ownerId,
      title: resolvedTitle,
      documentIds: uniqueDocIds,
    });

    return toConversationSummary(created);
  }

  public async listConversations(
    ownerId: Types.ObjectId,
    query: ListConversationsQueryInput,
  ): Promise<PaginatedResponse<ConversationSummary>> {
    const { items, totalItems } = await this.conversationRepo.listPaginatedForOwner(ownerId, query);
    const totalPages = totalItems === 0 ? 1 : Math.ceil(totalItems / query.limit);

    return {
      items: items.map(toConversationSummary),
      pagination: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages,
        hasNextPage: query.page < totalPages,
        hasPreviousPage: query.page > 1,
      },
    };
  }

  public async getConversationById(
    ownerId: Types.ObjectId,
    conversationId: string,
  ): Promise<ConversationDetailResponse> {
    const conversation = await this.conversationRepo.findByIdForOwner(conversationId, ownerId);
    if (!conversation) {
      throw new NotFoundError('Conversation not found');
    }

    const messages = await this.messageRepo.listByConversationForOwner(conversation._id, ownerId);

    return {
      conversation: toConversationSummary(conversation),
      messages: messages.map(toChatMessageSummary),
    };
  }

  public async sendMessage(params: {
    ownerId: Types.ObjectId;
    conversationId: string;
    question: string;
    documentIds?: string[];
    topK?: number;
  }): Promise<SendMessageResponse> {
    const conversation = await this.conversationRepo.findByIdForOwner(
      params.conversationId,
      params.ownerId,
    );
    if (!conversation) {
      throw new NotFoundError('Conversation not found');
    }

    const effectiveDocumentIds =
      params.documentIds !== undefined
        ? Array.from(
            new Set(params.documentIds.map((id) => toObjectId(id, 'documentId').toString())),
          )
        : conversation.documentIds.map((id) => id.toString());

    await this.conversationRepo.assertDocumentsOwnedByUser(params.ownerId, effectiveDocumentIds);

    const trimmedQuestion = params.question.trim();

    // Persist user message before invoking QA so generation failures preserve the user prompt
    // and never leave a misleading assistant response.
    const userMessage = await this.messageRepo.create({
      conversationId: conversation._id,
      ownerId: params.ownerId,
      role: MessageRole.USER,
      content: trimmedQuestion,
      documentVersionIds: [],
      insufficientEvidence: false,
    });

    const updatedTitle =
      conversation.title === DEFAULT_CONVERSATION_TITLE
        ? deriveTitleFromQuestion(trimmedQuestion)
        : undefined;

    await this.conversationRepo.recordMessageActivityForOwner({
      conversationId: conversation._id,
      ownerId: params.ownerId,
      lastMessageAt: userMessage.createdAt,
      title: updatedTitle,
      documentIds: params.documentIds !== undefined ? effectiveDocumentIds : undefined,
      messageCountDelta: 1,
    });

    const qaResult = await this.qaService.answerQuestion({
      ownerId: params.ownerId.toString(),
      question: trimmedQuestion,
      documentIds: effectiveDocumentIds.length > 0 ? effectiveDocumentIds : undefined,
      topK: params.topK,
    });

    const persistedCitations: IMessageCitation[] = qaResult.citations.map((citation) => ({
      citationId: citation.citationId,
      documentId: toObjectId(citation.documentId, 'documentId'),
      documentVersionId: toObjectId(citation.documentVersionId, 'documentVersionId'),
      versionNumber: citation.versionNumber,
      chunkId: toObjectId(citation.chunkId, 'chunkId'),
      documentTitle: citation.documentTitle,
      filename: citation.filename,
      pageNumber: citation.pageNumber,
      pageRange: citation.pageRange,
      heading: citation.heading,
      headingPath: [...citation.headingPath],
      quotedText: citation.excerpt,
      relevanceScore: citation.similarityScore,
    }));

    const uniqueChunkIds = Array.from(new Set(qaResult.citations.map((c) => c.chunkId)));
    const uniqueVersionIds = Array.from(
      new Set(qaResult.citations.map((c) => c.documentVersionId)),
    );

    const assistantMessage = await this.messageRepo.create({
      conversationId: conversation._id,
      ownerId: params.ownerId,
      role: MessageRole.ASSISTANT,
      content: qaResult.answer,
      citations: persistedCitations,
      retrievedChunkIds: uniqueChunkIds,
      documentVersionIds: uniqueVersionIds,
      insufficientEvidence: qaResult.insufficientEvidence,
      model: qaResult.metadata.model,
      tokenUsage: qaResult.metadata.tokenUsage ?? null,
    });

    const updatedConversation = await this.conversationRepo.recordMessageActivityForOwner({
      conversationId: conversation._id,
      ownerId: params.ownerId,
      lastMessageAt: assistantMessage.createdAt,
      messageCountDelta: 1,
    });

    logger.info(
      {
        ownerId: params.ownerId.toString(),
        conversationId: conversation._id.toString(),
        citationCount: persistedCitations.length,
        insufficientEvidence: qaResult.insufficientEvidence,
      },
      'Persisted grounded conversation message turn',
    );

    const finalConversation =
      updatedConversation ??
      (await this.conversationRepo.findByIdForOwner(conversation._id, params.ownerId));
    if (!finalConversation) {
      throw new NotFoundError('Conversation not found');
    }

    return {
      conversation: toConversationSummary(finalConversation),
      userMessage: toChatMessageSummary(userMessage),
      assistantMessage: toChatMessageSummary(assistantMessage),
    };
  }

  public async deleteConversation(
    ownerId: Types.ObjectId,
    conversationId: string,
  ): Promise<DeleteConversationResponse> {
    const existing = await this.conversationRepo.findByIdForOwner(conversationId, ownerId);
    if (!existing) {
      throw new NotFoundError('Conversation not found');
    }

    await this.messageRepo.deleteByConversationForOwner(existing._id, ownerId);
    await this.conversationRepo.deleteByIdForOwner(existing._id, ownerId);

    return {
      deleted: true,
      conversationId: existing._id.toString(),
    };
  }
}

export const conversationService = new ConversationService();
