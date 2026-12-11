import type { ChatMessageSummary, CitationReference, ConversationSummary } from '@lensvault/shared';
import type { IMessageCitation, MessageEntity } from '../messages/message.model.js';
import type { ConversationEntity } from './conversation.model.js';

function toCitationReference(citation: IMessageCitation): CitationReference {
  return {
    ...(citation.citationId ? { citationId: citation.citationId } : {}),
    documentId: citation.documentId.toString(),
    documentVersionId: citation.documentVersionId.toString(),
    ...(citation.versionNumber !== undefined ? { versionNumber: citation.versionNumber } : {}),
    chunkId: citation.chunkId.toString(),
    documentTitle: citation.documentTitle,
    ...(citation.filename ? { filename: citation.filename } : {}),
    pageNumber: citation.pageNumber,
    ...(citation.pageRange !== undefined ? { pageRange: citation.pageRange } : {}),
    ...(citation.heading !== undefined ? { heading: citation.heading } : {}),
    ...(citation.headingPath ? { headingPath: [...citation.headingPath] } : {}),
    quotedText: citation.quotedText,
    ...(citation.relevanceScore !== undefined ? { relevanceScore: citation.relevanceScore } : {}),
  };
}

export function toConversationSummary(conversation: ConversationEntity): ConversationSummary {
  return {
    id: conversation._id.toString(),
    ownerId: conversation.ownerId.toString(),
    title: conversation.title,
    documentIds: conversation.documentIds.map((id) => id.toString()),
    messageCount: conversation.messageCount ?? 0,
    lastMessageAt: conversation.lastMessageAt.toISOString(),
    createdAt: conversation.createdAt.toISOString(),
    updatedAt: conversation.updatedAt.toISOString(),
  };
}

export function toChatMessageSummary(message: MessageEntity): ChatMessageSummary {
  return {
    id: message._id.toString(),
    conversationId: message.conversationId.toString(),
    role: message.role,
    content: message.content,
    citations: message.citations.map(toCitationReference),
    documentVersionIds: (message.documentVersionIds ?? []).map((id) => id.toString()),
    insufficientEvidence: Boolean(message.insufficientEvidence),
    model: message.model ?? null,
    tokenUsage: message.tokenUsage
      ? {
          promptTokens: message.tokenUsage.promptTokens,
          completionTokens: message.tokenUsage.completionTokens,
          totalTokens: message.tokenUsage.totalTokens,
        }
      : null,
    createdAt: message.createdAt.toISOString(),
  };
}
