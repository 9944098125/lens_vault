import {
  DocumentStatus,
  ProcessingStageStatus,
  VersionProcessingStatus,
  type DocumentsListQueryInput,
} from '@lensvault/shared';
import type { Types } from 'mongoose';
import { NotFoundError } from '../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../common/utils/object-id.js';
import {
  buildOwnedResourceFilter,
  buildOwnerFilter,
} from '../../integrations/database/ownership.js';
import { DocumentVersionModel } from '../document-versions/document-version.model.js';
import { type DocumentEntity, DocumentModel } from './document.model.js';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const SORT_ALLOWLIST: Record<DocumentsListQueryInput['sort'], Record<string, 1 | -1>> = {
  newest: { createdAt: -1 },
  oldest: { createdAt: 1 },
  title_asc: { title: 1, createdAt: -1 },
  size_desc: { fileSize: -1, createdAt: -1 },
};

export interface CreateDocumentInput {
  ownerId: IdInput;
  title: string;
  originalFileName: string;
  mimeType: string;
  fileExtension: string;
  fileSize: number;
  storageKey: string;
  checksum: string;
  status?: DocumentStatus;
}

export class DocumentRepository {
  async create(input: CreateDocumentInput): Promise<DocumentEntity> {
    return DocumentModel.create({
      ownerId: toObjectId(input.ownerId, 'ownerId'),
      title: input.title,
      originalFileName: input.originalFileName,
      mimeType: input.mimeType,
      fileExtension: input.fileExtension,
      fileSize: input.fileSize,
      storageKey: input.storageKey,
      checksum: input.checksum,
      status: input.status ?? DocumentStatus.UPLOADING,
    });
  }

  async findByIdForOwner(
    documentId: IdInput,
    ownerId: IdInput,
    includeDeleted = false,
  ): Promise<DocumentEntity | null> {
    const baseFilter = buildOwnedResourceFilter(documentId, ownerId, 'documentId');
    const filter = includeDeleted
      ? baseFilter
      : { ...baseFilter, status: { $ne: DocumentStatus.DELETED } };
    return DocumentModel.findOne(filter).exec();
  }

  async findByChecksumForOwner(ownerId: IdInput, checksum: string): Promise<DocumentEntity | null> {
    return DocumentModel.findOne({
      ...buildOwnerFilter(ownerId),
      checksum: checksum.trim().toLowerCase(),
      status: { $ne: DocumentStatus.DELETED },
    }).exec();
  }

  async listForOwner(
    ownerId: IdInput,
    options?: { status?: DocumentStatus; limit?: number },
  ): Promise<DocumentEntity[]> {
    const filter: Record<string, unknown> = {
      ...buildOwnerFilter(ownerId),
      status: options?.status ?? { $ne: DocumentStatus.DELETED },
    };

    const query = DocumentModel.find(filter).sort({ updatedAt: -1 });
    if (options?.limit) {
      query.limit(options.limit);
    }
    return query.exec();
  }

  async findReadyDocumentsForOwner(
    ownerId: IdInput,
    documentIds?: IdInput[],
  ): Promise<Array<{ _id: Types.ObjectId; currentVersionId: Types.ObjectId | null }>> {
    const filter: Record<string, unknown> = {
      ...buildOwnerFilter(ownerId),
      status: { $in: [DocumentStatus.INDEXED, DocumentStatus.READY] },
      currentVersionId: { $ne: null },
    };

    if (documentIds && documentIds.length > 0) {
      filter._id = { $in: documentIds.map((id) => toObjectId(id, 'documentId')) };
    }

    return DocumentModel.find(filter).select({ _id: 1, currentVersionId: 1 }).lean().exec();
  }

  /**
   * Resolves active, indexed document versions owned by the authenticated user.
   * When requestedDocumentIds are supplied, every requested ID must belong to an
   * active (non-deleted/non-deleting) document owned by ownerId or NotFoundError is thrown.
   */
  async resolveRetrievableDocumentsForOwner(
    ownerId: IdInput,
    requestedDocumentIds?: IdInput[],
  ): Promise<
    Array<{
      documentId: Types.ObjectId;
      documentVersionId: Types.ObjectId;
      versionNumber: number;
      documentTitle: string;
      originalFileName: string;
      embeddingModel: string | null;
      embeddingDimensions: number | null;
    }>
  > {
    const ownerObjectId = toObjectId(ownerId, 'ownerId');
    const uniqueDocIds = requestedDocumentIds
      ? Array.from(
          new Set(requestedDocumentIds.map((id) => toObjectId(id, 'documentId').toString())),
        )
      : undefined;

    if (uniqueDocIds && uniqueDocIds.length > 0) {
      const requestedDocs = await DocumentModel.find({
        _id: { $in: uniqueDocIds.map((id) => toObjectId(id, 'documentId')) },
        ownerId: ownerObjectId,
        status: { $nin: [DocumentStatus.DELETED, DocumentStatus.DELETING] },
      })
        .select({ _id: 1, title: 1, originalFileName: 1, status: 1, currentVersionId: 1 })
        .lean()
        .exec();

      if (requestedDocs.length !== uniqueDocIds.length) {
        throw new NotFoundError('Document not found');
      }

      const indexedDocs = requestedDocs.filter(
        (doc) =>
          (doc.status === DocumentStatus.INDEXED || doc.status === DocumentStatus.READY) &&
          doc.currentVersionId !== null,
      );

      return this.attachActiveIndexedVersions(ownerObjectId, indexedDocs);
    }

    const allIndexedDocs = await DocumentModel.find({
      ownerId: ownerObjectId,
      status: { $in: [DocumentStatus.INDEXED, DocumentStatus.READY] },
      currentVersionId: { $ne: null },
    })
      .select({ _id: 1, title: 1, originalFileName: 1, status: 1, currentVersionId: 1 })
      .lean()
      .exec();

    return this.attachActiveIndexedVersions(ownerObjectId, allIndexedDocs);
  }

  private async attachActiveIndexedVersions(
    ownerObjectId: Types.ObjectId,
    docs: Array<{
      _id: Types.ObjectId;
      title: string;
      originalFileName: string;
      currentVersionId: Types.ObjectId | null;
    }>,
  ) {
    if (docs.length === 0) {
      return [];
    }

    const versionIds = docs
      .map((doc) => doc.currentVersionId)
      .filter((id): id is Types.ObjectId => id !== null);
    if (versionIds.length === 0) {
      return [];
    }

    const docById = new Map(docs.map((doc) => [doc._id.toString(), doc]));

    const versions = await DocumentVersionModel.find({
      _id: { $in: versionIds },
      ownerId: ownerObjectId,
      documentId: { $in: docs.map((doc) => doc._id) },
      processingStatus: {
        $in: [VersionProcessingStatus.INDEXED, VersionProcessingStatus.READY],
      },
      embeddingStatus: ProcessingStageStatus.COMPLETED,
    })
      .select({
        _id: 1,
        documentId: 1,
        versionNumber: 1,
        embeddingModel: 1,
        embeddingDimensions: 1,
      })
      .lean()
      .exec();

    const resolved: Array<{
      documentId: Types.ObjectId;
      documentVersionId: Types.ObjectId;
      versionNumber: number;
      documentTitle: string;
      originalFileName: string;
      embeddingModel: string | null;
      embeddingDimensions: number | null;
    }> = [];

    for (const version of versions) {
      const parentDoc = docById.get(version.documentId.toString());
      if (!parentDoc || parentDoc.currentVersionId?.toString() !== version._id.toString()) {
        continue;
      }

      resolved.push({
        documentId: parentDoc._id,
        documentVersionId: version._id,
        versionNumber: version.versionNumber,
        documentTitle: parentDoc.title,
        originalFileName: parentDoc.originalFileName,
        embeddingModel: version.embeddingModel ?? null,
        embeddingDimensions: version.embeddingDimensions ?? null,
      });
    }

    return resolved;
  }

  async setCurrentVersionForOwner(
    documentId: IdInput,
    ownerId: IdInput,
    versionId: IdInput,
    status: DocumentStatus,
  ): Promise<DocumentEntity> {
    const updated = await DocumentModel.findOneAndUpdate(
      buildOwnedResourceFilter(documentId, ownerId, 'documentId'),
      {
        $set: {
          currentVersionId: toObjectId(versionId, 'versionId'),
          status,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).exec();

    if (!updated) {
      throw new NotFoundError('Document not found');
    }

    return updated;
  }

  async listPaginatedForOwner(
    ownerId: IdInput,
    query: DocumentsListQueryInput,
  ): Promise<{ items: DocumentEntity[]; totalItems: number }> {
    const filter: Record<string, unknown> = {
      ...buildOwnerFilter(ownerId),
      status: query.status !== 'all' ? query.status : { $ne: DocumentStatus.DELETED },
    };

    if (query.fileType !== 'all') {
      filter.fileExtension = query.fileType;
    }

    const searchTerm = query.search?.trim();
    if (searchTerm) {
      const regex = new RegExp(escapeRegex(searchTerm), 'i');
      filter.$or = [{ title: regex }, { originalFileName: regex }];
    }

    const sortOrder = SORT_ALLOWLIST[query.sort];
    const skip = (query.page - 1) * query.limit;

    const [items, totalItems] = await Promise.all([
      DocumentModel.find(filter).sort(sortOrder).skip(skip).limit(query.limit).exec(),
      DocumentModel.countDocuments(filter).exec(),
    ]);

    return { items, totalItems };
  }

  async markDeletingForOwner(documentId: IdInput, ownerId: IdInput): Promise<DocumentEntity> {
    const updated = await DocumentModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(documentId, ownerId, 'documentId'),
        status: { $ne: DocumentStatus.DELETED },
      },
      { $set: { status: DocumentStatus.DELETING } },
      { returnDocument: 'after' },
    ).exec();

    if (!updated) {
      throw new NotFoundError('Document not found');
    }

    return updated;
  }

  async deleteByIdForOwner(documentId: IdInput, ownerId: IdInput): Promise<boolean> {
    const result = await DocumentModel.deleteOne(
      buildOwnedResourceFilter(documentId, ownerId, 'documentId'),
    ).exec();
    return result.deletedCount > 0;
  }

  async updateExtractionStateForOwner(
    documentId: IdInput,
    ownerId: IdInput,
    update: {
      status: DocumentStatus;
      totalPages?: number;
      totalChunks?: number;
      wordCount?: number;
      lastProcessedAt?: Date | null;
      processingError?: string | null;
    },
  ): Promise<DocumentEntity | null> {
    const fields: Record<string, unknown> = { status: update.status };
    if (update.totalPages !== undefined) fields.totalPages = update.totalPages;
    if (update.totalChunks !== undefined) fields.totalChunks = update.totalChunks;
    if (update.wordCount !== undefined) fields.wordCount = update.wordCount;
    if (update.lastProcessedAt !== undefined) fields.lastProcessedAt = update.lastProcessedAt;
    if (update.processingError !== undefined) fields.processingError = update.processingError;

    return DocumentModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(documentId, ownerId, 'documentId'),
        status: { $nin: [DocumentStatus.DELETING, DocumentStatus.DELETED] },
      },
      { $set: fields },
      { returnDocument: 'after', runValidators: true },
    ).exec();
  }
}

export const documentRepository = new DocumentRepository();
