import { MessageRole } from '@lensvault/shared';
import { NotFoundError } from '../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../common/utils/object-id.js';
import { buildOwnedResourceFilter } from '../../integrations/database/ownership.js';
import { ConversationModel } from '../conversations/conversation.model.js';
import {
  type IMessageCitation,
  type IMessageTokenUsage,
  type MessageEntity,
  MessageModel,
} from './message.model.js';

export interface CreateMessageInput {
  conversationId: IdInput;
  ownerId: IdInput;
  role: MessageRole;
  content: string;
  citations?: IMessageCitation[];
  retrievedChunkIds?: IdInput[];
  documentVersionIds?: IdInput[];
  insufficientEvidence?: boolean;
  model?: string | null;
  tokenUsage?: IMessageTokenUsage | null;
}

export class MessageRepository {
  async create(input: CreateMessageInput): Promise<MessageEntity> {
    const conversationFilter = buildOwnedResourceFilter(
      input.conversationId,
      input.ownerId,
      'conversationId',
    );
    const conversationExists = await ConversationModel.exists(conversationFilter);
    if (!conversationExists) {
      throw new NotFoundError('Conversation not found for this owner');
    }

    const message = await MessageModel.create({
      conversationId: conversationFilter._id,
      ownerId: conversationFilter.ownerId,
      role: input.role,
      content: input.content,
      citations: input.citations ?? [],
      retrievedChunkIds: (input.retrievedChunkIds ?? []).map((id) => toObjectId(id, 'chunkId')),
      documentVersionIds: (input.documentVersionIds ?? []).map((id) =>
        toObjectId(id, 'documentVersionId'),
      ),
      insufficientEvidence: input.insufficientEvidence ?? false,
      model: input.model ?? null,
      tokenUsage: input.tokenUsage ?? null,
    });

    await ConversationModel.updateOne(conversationFilter, {
      $set: { lastMessageAt: message.createdAt },
    }).exec();

    return message;
  }

  async listByConversationForOwner(
    conversationId: IdInput,
    ownerId: IdInput,
    limit = 500,
  ): Promise<MessageEntity[]> {
    return MessageModel.find({
      conversationId: toObjectId(conversationId, 'conversationId'),
      ownerId: toObjectId(ownerId, 'ownerId'),
      role: { $ne: MessageRole.SYSTEM },
    })
      .sort({ createdAt: 1 })
      .limit(Math.max(1, limit))
      .exec();
  }

  async scrubDeletedDocumentReferencesForOwner(params: {
    ownerId: IdInput;
    documentId: IdInput;
    versionIds: IdInput[];
    chunkIds: IdInput[];
  }): Promise<number> {
    const ownerObjectId = toObjectId(params.ownerId, 'ownerId');
    const docObjectId = toObjectId(params.documentId, 'documentId');
    const versionObjectIds = params.versionIds.map((id) => toObjectId(id, 'documentVersionId'));
    const chunkObjectIds = params.chunkIds.map((id) => toObjectId(id, 'chunkId'));

    const pullFilter: Record<string, unknown> = {
      citations: { documentId: docObjectId },
    };
    if (versionObjectIds.length > 0) {
      pullFilter.documentVersionIds = { $in: versionObjectIds };
    }
    if (chunkObjectIds.length > 0) {
      pullFilter.retrievedChunkIds = { $in: chunkObjectIds };
    }

    const result = await MessageModel.updateMany(
      {
        ownerId: ownerObjectId,
        $or: [
          { 'citations.documentId': docObjectId },
          ...(versionObjectIds.length > 0
            ? [{ documentVersionIds: { $in: versionObjectIds } }]
            : []),
          ...(chunkObjectIds.length > 0 ? [{ retrievedChunkIds: { $in: chunkObjectIds } }] : []),
        ],
      },
      { $pull: pullFilter },
    ).exec();

    return result.modifiedCount;
  }

  async deleteByConversationForOwner(conversationId: IdInput, ownerId: IdInput): Promise<number> {
    const result = await MessageModel.deleteMany({
      conversationId: toObjectId(conversationId, 'conversationId'),
      ownerId: toObjectId(ownerId, 'ownerId'),
    }).exec();
    return result.deletedCount;
  }
}

export const messageRepository = new MessageRepository();
