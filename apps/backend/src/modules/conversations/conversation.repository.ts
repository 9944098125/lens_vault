import { DocumentStatus, type ListConversationsQueryInput } from '@lensvault/shared';
import { ForbiddenError } from '../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../common/utils/object-id.js';
import {
  buildOwnedResourceFilter,
  buildOwnerFilter,
} from '../../integrations/database/ownership.js';
import { DocumentModel } from '../documents/document.model.js';
import { type ConversationEntity, ConversationModel } from './conversation.model.js';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface CreateConversationInput {
  ownerId: IdInput;
  title: string;
  documentIds?: IdInput[];
}

export class ConversationRepository {
  async assertDocumentsOwnedByUser(ownerId: IdInput, documentIds: IdInput[]): Promise<void> {
    if (documentIds.length === 0) {
      return;
    }

    const ownerObjectId = toObjectId(ownerId, 'ownerId');
    const uniqueDocIds = Array.from(
      new Set(documentIds.map((id) => toObjectId(id, 'documentId').toString())),
    ).map((id) => toObjectId(id, 'documentId'));

    const ownedCount = await DocumentModel.countDocuments({
      _id: { $in: uniqueDocIds },
      ownerId: ownerObjectId,
      status: { $nin: [DocumentStatus.DELETED, DocumentStatus.DELETING] },
    }).exec();

    if (ownedCount !== uniqueDocIds.length) {
      throw new ForbiddenError('One or more referenced documents do not belong to the user');
    }
  }

  async create(input: CreateConversationInput): Promise<ConversationEntity> {
    const documentIds = input.documentIds ?? [];
    await this.assertDocumentsOwnedByUser(input.ownerId, documentIds);

    return ConversationModel.create({
      ownerId: toObjectId(input.ownerId, 'ownerId'),
      title: input.title,
      documentIds: documentIds.map((id) => toObjectId(id, 'documentId')),
      lastMessageAt: new Date(),
    });
  }

  async findByIdForOwner(
    conversationId: IdInput,
    ownerId: IdInput,
  ): Promise<ConversationEntity | null> {
    return ConversationModel.findOne(
      buildOwnedResourceFilter(conversationId, ownerId, 'conversationId'),
    ).exec();
  }

  async listForOwner(ownerId: IdInput): Promise<ConversationEntity[]> {
    return ConversationModel.find(buildOwnerFilter(ownerId))
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .exec();
  }

  async listPaginatedForOwner(
    ownerId: IdInput,
    query: ListConversationsQueryInput,
  ): Promise<{ items: ConversationEntity[]; totalItems: number }> {
    const filter: Record<string, unknown> = {
      ...buildOwnerFilter(ownerId),
    };

    const searchTerm = query.search?.trim();
    if (searchTerm) {
      filter.title = new RegExp(escapeRegex(searchTerm), 'i');
    }

    const skip = (query.page - 1) * query.limit;

    const [items, totalItems] = await Promise.all([
      ConversationModel.find(filter)
        .sort({ lastMessageAt: -1, updatedAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .exec(),
      ConversationModel.countDocuments(filter).exec(),
    ]);

    return { items, totalItems };
  }

  async recordMessageActivityForOwner(params: {
    conversationId: IdInput;
    ownerId: IdInput;
    lastMessageAt: Date;
    title?: string;
    documentIds?: IdInput[];
    messageCountDelta?: number;
  }): Promise<ConversationEntity | null> {
    const setFields: Record<string, unknown> = {
      lastMessageAt: params.lastMessageAt,
    };

    if (params.title !== undefined) {
      setFields.title = params.title;
    }
    if (params.documentIds !== undefined) {
      setFields.documentIds = params.documentIds.map((id) => toObjectId(id, 'documentId'));
    }

    const delta = params.messageCountDelta ?? 1;

    return ConversationModel.findOneAndUpdate(
      buildOwnedResourceFilter(params.conversationId, params.ownerId, 'conversationId'),
      {
        $set: setFields,
        $inc: { messageCount: delta },
      },
      { returnDocument: 'after', runValidators: true },
    ).exec();
  }

  async removeDocumentReferenceForOwner(ownerId: IdInput, documentId: IdInput): Promise<number> {
    const ownerObjectId = toObjectId(ownerId, 'ownerId');
    const docObjectId = toObjectId(documentId, 'documentId');
    const result = await ConversationModel.updateMany(
      { ownerId: ownerObjectId, documentIds: docObjectId },
      { $pull: { documentIds: docObjectId } },
    ).exec();
    return result.modifiedCount;
  }

  async deleteByIdForOwner(conversationId: IdInput, ownerId: IdInput): Promise<boolean> {
    const result = await ConversationModel.deleteOne(
      buildOwnedResourceFilter(conversationId, ownerId, 'conversationId'),
    ).exec();
    return result.deletedCount > 0;
  }
}

export const conversationRepository = new ConversationRepository();
