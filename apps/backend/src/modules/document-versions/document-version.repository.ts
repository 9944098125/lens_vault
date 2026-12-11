import { ProcessingStageStatus, VersionProcessingStatus } from '@lensvault/shared';
import { NotFoundError } from '../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../common/utils/object-id.js';
import { buildOwnedResourceFilter } from '../../integrations/database/ownership.js';
import { DocumentModel } from '../documents/document.model.js';
import { type DocumentVersionEntity, DocumentVersionModel } from './document-version.model.js';

export interface CreateDocumentVersionInput {
  documentId: IdInput;
  ownerId: IdInput;
  versionNumber: number;
  originalFileName: string;
  storageKey: string;
  checksum: string;
  fileSize: number;
  mimeType: string;
  processingStatus?: VersionProcessingStatus;
  extractedTextStatus?: ProcessingStageStatus;
  embeddingStatus?: ProcessingStageStatus;
}

const STALE_STAGE_LOCK_MS = 10 * 60 * 1000;

export class DocumentVersionRepository {
  async create(input: CreateDocumentVersionInput): Promise<DocumentVersionEntity> {
    const ownerFilter = buildOwnedResourceFilter(input.documentId, input.ownerId, 'documentId');
    const parentDocument = await DocumentModel.exists(ownerFilter);
    if (!parentDocument) {
      throw new NotFoundError('Document not found for this owner');
    }

    return DocumentVersionModel.create({
      documentId: ownerFilter._id,
      ownerId: ownerFilter.ownerId,
      versionNumber: input.versionNumber,
      originalFileName: input.originalFileName,
      storageKey: input.storageKey,
      checksum: input.checksum,
      fileSize: input.fileSize,
      mimeType: input.mimeType,
      ...(input.processingStatus ? { processingStatus: input.processingStatus } : {}),
      ...(input.extractedTextStatus ? { extractedTextStatus: input.extractedTextStatus } : {}),
      ...(input.embeddingStatus ? { embeddingStatus: input.embeddingStatus } : {}),
    });
  }

  async findByIdForOwner(
    versionId: IdInput,
    ownerId: IdInput,
  ): Promise<DocumentVersionEntity | null> {
    return DocumentVersionModel.findOne(
      buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
    ).exec();
  }

  async findByDocumentAndVersionForOwner(
    documentId: IdInput,
    ownerId: IdInput,
    versionNumber: number,
  ): Promise<DocumentVersionEntity | null> {
    return DocumentVersionModel.findOne({
      documentId: toObjectId(documentId, 'documentId'),
      ownerId: toObjectId(ownerId, 'ownerId'),
      versionNumber,
    }).exec();
  }

  async listByDocumentForOwner(
    documentId: IdInput,
    ownerId: IdInput,
  ): Promise<DocumentVersionEntity[]> {
    return DocumentVersionModel.find({
      documentId: toObjectId(documentId, 'documentId'),
      ownerId: toObjectId(ownerId, 'ownerId'),
    })
      .sort({ versionNumber: -1 })
      .exec();
  }

  async deleteByDocumentForOwner(documentId: IdInput, ownerId: IdInput): Promise<number> {
    const result = await DocumentVersionModel.deleteMany({
      documentId: toObjectId(documentId, 'documentId'),
      ownerId: toObjectId(ownerId, 'ownerId'),
    }).exec();
    return result.deletedCount;
  }

  async markDeletingByDocumentForOwner(documentId: IdInput, ownerId: IdInput): Promise<void> {
    await DocumentVersionModel.updateMany(
      {
        documentId: toObjectId(documentId, 'documentId'),
        ownerId: toObjectId(ownerId, 'ownerId'),
        processingStatus: { $ne: VersionProcessingStatus.DELETED },
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.DELETING,
        },
      },
    ).exec();
  }

  async claimForExtraction(
    versionId: IdInput,
    ownerId: IdInput,
  ): Promise<DocumentVersionEntity | null> {
    const staleCutoff = new Date(Date.now() - STALE_STAGE_LOCK_MS);
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        $or: [
          {
            processingStatus: {
              $nin: [
                VersionProcessingStatus.EXTRACTING,
                VersionProcessingStatus.CHUNKING,
                VersionProcessingStatus.EMBEDDING,
                VersionProcessingStatus.DELETING,
                VersionProcessingStatus.DELETED,
              ],
            },
          },
          {
            processingStatus: VersionProcessingStatus.EXTRACTING,
            extractionStartedAt: { $lt: staleCutoff },
          },
        ],
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.EXTRACTING,
          extractedTextStatus: ProcessingStageStatus.PROCESSING,
          extractionStartedAt: new Date(),
          extractionCompletedAt: null,
          extractionError: null,
        },
      },
      { returnDocument: 'after' },
    ).exec();
  }

  async markExtractionSucceeded(
    versionId: IdInput,
    ownerId: IdInput,
    update: {
      extractionStorageKey: string;
      extractionVersion: number;
      totalPages: number;
      wordCount: number;
      characterCount: number;
      extractionWarnings: string[];
    },
  ): Promise<DocumentVersionEntity | null> {
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        processingStatus: {
          $nin: [VersionProcessingStatus.DELETING, VersionProcessingStatus.DELETED],
        },
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.EXTRACTED,
          extractedTextStatus: ProcessingStageStatus.COMPLETED,
          extractionCompletedAt: new Date(),
          extractionStorageKey: update.extractionStorageKey,
          extractionVersion: update.extractionVersion,
          totalPages: update.totalPages,
          wordCount: update.wordCount,
          characterCount: update.characterCount,
          extractionWarnings: update.extractionWarnings,
          extractionError: null,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).exec();
  }

  async markExtractionFailed(
    versionId: IdInput,
    ownerId: IdInput,
    update: {
      extractionError: string;
      extractionWarnings?: string[];
    },
  ): Promise<DocumentVersionEntity | null> {
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        processingStatus: {
          $nin: [VersionProcessingStatus.DELETING, VersionProcessingStatus.DELETED],
        },
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.EXTRACTION_FAILED,
          extractedTextStatus: ProcessingStageStatus.FAILED,
          extractionCompletedAt: new Date(),
          extractionError: update.extractionError,
          ...(update.extractionWarnings ? { extractionWarnings: update.extractionWarnings } : {}),
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).exec();
  }

  async claimForChunking(
    versionId: IdInput,
    ownerId: IdInput,
  ): Promise<DocumentVersionEntity | null> {
    const staleCutoff = new Date(Date.now() - STALE_STAGE_LOCK_MS);
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        extractedTextStatus: ProcessingStageStatus.COMPLETED,
        $or: [
          {
            processingStatus: {
              $in: [
                VersionProcessingStatus.EXTRACTED,
                VersionProcessingStatus.CHUNKING_FAILED,
                VersionProcessingStatus.CHUNKED,
                VersionProcessingStatus.EMBEDDING_FAILED,
                VersionProcessingStatus.INDEXED,
              ],
            },
          },
          {
            processingStatus: VersionProcessingStatus.CHUNKING,
            chunkingStartedAt: { $lt: staleCutoff },
          },
        ],
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.CHUNKING,
          chunkingStartedAt: new Date(),
          chunkingCompletedAt: null,
          chunkingError: null,
        },
      },
      { returnDocument: 'after' },
    ).exec();
  }

  async markChunkingSucceeded(
    versionId: IdInput,
    ownerId: IdInput,
    update: { totalChunks: number },
  ): Promise<DocumentVersionEntity | null> {
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        processingStatus: {
          $nin: [VersionProcessingStatus.DELETING, VersionProcessingStatus.DELETED],
        },
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.CHUNKED,
          embeddingStatus: ProcessingStageStatus.PENDING,
          chunkingCompletedAt: new Date(),
          totalChunks: update.totalChunks,
          chunkingError: null,
          embeddingModel: null,
          embeddingDimensions: null,
          embeddingCompletedAt: null,
          embeddingError: null,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).exec();
  }

  async markChunkingFailed(
    versionId: IdInput,
    ownerId: IdInput,
    update: { chunkingError: string },
  ): Promise<DocumentVersionEntity | null> {
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        processingStatus: {
          $nin: [VersionProcessingStatus.DELETING, VersionProcessingStatus.DELETED],
        },
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.CHUNKING_FAILED,
          chunkingCompletedAt: new Date(),
          chunkingError: update.chunkingError,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).exec();
  }

  async claimForEmbedding(
    versionId: IdInput,
    ownerId: IdInput,
  ): Promise<DocumentVersionEntity | null> {
    const staleCutoff = new Date(Date.now() - STALE_STAGE_LOCK_MS);
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        extractedTextStatus: ProcessingStageStatus.COMPLETED,
        totalChunks: { $gt: 0 },
        $or: [
          {
            processingStatus: {
              $in: [
                VersionProcessingStatus.CHUNKED,
                VersionProcessingStatus.EMBEDDING_FAILED,
                VersionProcessingStatus.INDEXED,
              ],
            },
          },
          {
            processingStatus: VersionProcessingStatus.EMBEDDING,
            embeddingStartedAt: { $lt: staleCutoff },
          },
        ],
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.EMBEDDING,
          embeddingStatus: ProcessingStageStatus.PROCESSING,
          embeddingStartedAt: new Date(),
          embeddingCompletedAt: null,
          embeddingError: null,
        },
      },
      { returnDocument: 'after' },
    ).exec();
  }

  async markEmbeddingSucceeded(
    versionId: IdInput,
    ownerId: IdInput,
    update: { model: string; dimensions: number },
  ): Promise<DocumentVersionEntity | null> {
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        processingStatus: {
          $nin: [VersionProcessingStatus.DELETING, VersionProcessingStatus.DELETED],
        },
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.INDEXED,
          embeddingStatus: ProcessingStageStatus.COMPLETED,
          embeddingModel: update.model,
          embeddingDimensions: update.dimensions,
          embeddingCompletedAt: new Date(),
          embeddingError: null,
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).exec();
  }

  async markEmbeddingFailed(
    versionId: IdInput,
    ownerId: IdInput,
    update: { embeddingError: string; model?: string; dimensions?: number },
  ): Promise<DocumentVersionEntity | null> {
    return DocumentVersionModel.findOneAndUpdate(
      {
        ...buildOwnedResourceFilter(versionId, ownerId, 'documentVersionId'),
        processingStatus: {
          $nin: [VersionProcessingStatus.DELETING, VersionProcessingStatus.DELETED],
        },
      },
      {
        $set: {
          processingStatus: VersionProcessingStatus.EMBEDDING_FAILED,
          embeddingStatus: ProcessingStageStatus.FAILED,
          embeddingCompletedAt: new Date(),
          embeddingError: update.embeddingError,
          ...(update.model !== undefined ? { embeddingModel: update.model } : {}),
          ...(update.dimensions !== undefined ? { embeddingDimensions: update.dimensions } : {}),
        },
      },
      { returnDocument: 'after', runValidators: true },
    ).exec();
  }
}

export const documentVersionRepository = new DocumentVersionRepository();
