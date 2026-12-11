import { VersionProcessingStatus } from '@lensvault/shared';
import crypto from 'node:crypto';
import type { Types } from 'mongoose';
import { NotFoundError } from '../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../common/utils/object-id.js';
import {
  type VectorSearchPreFilter,
  buildVectorSearchPreFilter,
} from '../../integrations/database/vector-search.js';
import { DocumentVersionModel } from '../document-versions/document-version.model.js';
import {
  type DocumentChunkEntity,
  DocumentChunkModel,
  type IChunkEmbeddingMetadata,
  type IDocumentChunkMetadata,
  type IPageRange,
} from './document-chunk.model.js';

export const STAGING_CHUNK_INDEX_OFFSET = 1_000_000_000;

export interface CreateDocumentChunkInput {
  chunkIndex: number;
  content: string;
  contentHash?: string;
  embedding?: number[];
  tokenCount: number;
  pageNumber?: number | null;
  pageRange?: IPageRange | null;
  metadata: IDocumentChunkMetadata;
}

export interface ChunkForEmbedding {
  _id: Types.ObjectId;
  chunkIndex: number;
  content: string;
  contentHash: string;
  embeddingLength: number;
  embeddingMetadata?: IChunkEmbeddingMetadata | null;
}

export interface SaveChunkEmbeddingUpdate {
  chunkId: IdInput;
  embedding: number[];
  embeddingMetadata: IChunkEmbeddingMetadata;
}

function computeContentHash(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export class DocumentChunkRepository {
  async insertManyForVersion(
    ownerId: IdInput,
    documentId: IdInput,
    documentVersionId: IdInput,
    chunks: CreateDocumentChunkInput[],
  ): Promise<DocumentChunkEntity[]> {
    const ownerObjectId = toObjectId(ownerId, 'ownerId');
    const documentObjectId = toObjectId(documentId, 'documentId');
    const versionObjectId = toObjectId(documentVersionId, 'documentVersionId');

    const ownedVersion = await DocumentVersionModel.exists({
      _id: versionObjectId,
      documentId: documentObjectId,
      ownerId: ownerObjectId,
    });

    if (!ownedVersion) {
      throw new NotFoundError('Document version not found for this document and owner');
    }

    if (chunks.length === 0) {
      return [];
    }

    const docs = chunks.map((chunk) => ({
      ownerId: ownerObjectId,
      documentId: documentObjectId,
      documentVersionId: versionObjectId,
      chunkIndex: chunk.chunkIndex,
      content: chunk.content,
      contentHash: chunk.contentHash ?? computeContentHash(chunk.content),
      ...(chunk.embedding !== undefined ? { embedding: chunk.embedding } : {}),
      tokenCount: chunk.tokenCount,
      pageNumber: chunk.pageNumber ?? null,
      pageRange: chunk.pageRange ?? null,
      metadata: chunk.metadata,
    }));

    return DocumentChunkModel.insertMany(docs, { ordered: true });
  }

  /**
   * Idempotently replaces all chunks for a document version without deleting previously
   * valid chunks until the replacement chunk set is durably persisted. Works on both
   * standalone MongoDB instances and replica sets without requiring multi-document transactions.
   */
  async replaceForVersionSafely(
    ownerId: IdInput,
    documentId: IdInput,
    documentVersionId: IdInput,
    chunks: CreateDocumentChunkInput[],
  ): Promise<DocumentChunkEntity[]> {
    const ownerObjectId = toObjectId(ownerId, 'ownerId');
    const documentObjectId = toObjectId(documentId, 'documentId');
    const versionObjectId = toObjectId(documentVersionId, 'documentVersionId');

    const ownedVersion = await DocumentVersionModel.findOne({
      _id: versionObjectId,
      documentId: documentObjectId,
      ownerId: ownerObjectId,
      processingStatus: {
        $nin: [VersionProcessingStatus.DELETING, VersionProcessingStatus.DELETED],
      },
    })
      .select({ _id: 1 })
      .lean()
      .exec();

    if (!ownedVersion) {
      throw new NotFoundError('Document version not found for this document and owner');
    }

    // Remove any orphaned staging records from an interrupted previous run.
    await DocumentChunkModel.deleteMany({
      ownerId: ownerObjectId,
      documentVersionId: versionObjectId,
      chunkIndex: { $gte: STAGING_CHUNK_INDEX_OFFSET },
    }).exec();

    if (chunks.length > 0) {
      const stagedDocs = chunks.map((chunk) => ({
        ownerId: ownerObjectId,
        documentId: documentObjectId,
        documentVersionId: versionObjectId,
        chunkIndex: STAGING_CHUNK_INDEX_OFFSET + chunk.chunkIndex,
        content: chunk.content,
        contentHash: chunk.contentHash ?? computeContentHash(chunk.content),
        ...(chunk.embedding !== undefined ? { embedding: chunk.embedding } : {}),
        tokenCount: chunk.tokenCount,
        pageNumber: chunk.pageNumber ?? null,
        pageRange: chunk.pageRange ?? null,
        metadata: chunk.metadata,
      }));

      try {
        const INSERT_BATCH_SIZE = 250;
        for (let offset = 0; offset < stagedDocs.length; offset += INSERT_BATCH_SIZE) {
          await DocumentChunkModel.insertMany(
            stagedDocs.slice(offset, offset + INSERT_BATCH_SIZE),
            {
              ordered: true,
            },
          );
        }
      } catch (error) {
        await DocumentChunkModel.deleteMany({
          ownerId: ownerObjectId,
          documentVersionId: versionObjectId,
          chunkIndex: { $gte: STAGING_CHUNK_INDEX_OFFSET },
        }).catch(() => undefined);
        throw error;
      }
    }

    await DocumentChunkModel.deleteMany({
      ownerId: ownerObjectId,
      documentVersionId: versionObjectId,
      chunkIndex: { $lt: STAGING_CHUNK_INDEX_OFFSET },
    }).exec();

    if (chunks.length > 0) {
      await DocumentChunkModel.updateMany(
        {
          ownerId: ownerObjectId,
          documentVersionId: versionObjectId,
          chunkIndex: { $gte: STAGING_CHUNK_INDEX_OFFSET },
        },
        { $inc: { chunkIndex: -STAGING_CHUNK_INDEX_OFFSET } },
      ).exec();
    }

    return this.findByVersionForOwner(ownerObjectId, versionObjectId);
  }

  async findBatchForEmbedding(params: {
    ownerId: IdInput;
    documentId: IdInput;
    documentVersionId: IdInput;
    afterChunkIndex: number;
    limit: number;
  }): Promise<ChunkForEmbedding[]> {
    const ownerObjectId = toObjectId(params.ownerId, 'ownerId');
    const documentObjectId = toObjectId(params.documentId, 'documentId');
    const versionObjectId = toObjectId(params.documentVersionId, 'documentVersionId');

    return DocumentChunkModel.aggregate<ChunkForEmbedding>([
      {
        $match: {
          ownerId: ownerObjectId,
          documentId: documentObjectId,
          documentVersionId: versionObjectId,
          chunkIndex: {
            $gt: params.afterChunkIndex,
            $lt: STAGING_CHUNK_INDEX_OFFSET,
          },
        },
      },
      { $sort: { chunkIndex: 1 } },
      { $limit: Math.max(1, params.limit) },
      {
        $project: {
          _id: 1,
          chunkIndex: 1,
          content: 1,
          contentHash: 1,
          embeddingMetadata: 1,
          embeddingLength: {
            $cond: [{ $isArray: '$embedding' }, { $size: '$embedding' }, 0],
          },
        },
      },
    ]).exec();
  }

  async saveBatchEmbeddingsForOwner(params: {
    ownerId: IdInput;
    documentId: IdInput;
    documentVersionId: IdInput;
    updates: SaveChunkEmbeddingUpdate[];
  }): Promise<number> {
    if (params.updates.length === 0) {
      return 0;
    }

    const ownerObjectId = toObjectId(params.ownerId, 'ownerId');
    const documentObjectId = toObjectId(params.documentId, 'documentId');
    const versionObjectId = toObjectId(params.documentVersionId, 'documentVersionId');

    const result = await DocumentChunkModel.bulkWrite(
      params.updates.map((update) => ({
        updateOne: {
          filter: {
            _id: toObjectId(update.chunkId, 'chunkId'),
            ownerId: ownerObjectId,
            documentId: documentObjectId,
            documentVersionId: versionObjectId,
            chunkIndex: { $lt: STAGING_CHUNK_INDEX_OFFSET },
          },
          update: {
            $set: {
              embedding: update.embedding,
              embeddingMetadata: update.embeddingMetadata,
            },
          },
        },
      })),
      { ordered: true },
    );

    return result.matchedCount;
  }

  async countTotalChunksForVersion(params: {
    ownerId: IdInput;
    documentId: IdInput;
    documentVersionId: IdInput;
  }): Promise<number> {
    return DocumentChunkModel.countDocuments({
      ownerId: toObjectId(params.ownerId, 'ownerId'),
      documentId: toObjectId(params.documentId, 'documentId'),
      documentVersionId: toObjectId(params.documentVersionId, 'documentVersionId'),
      chunkIndex: { $lt: STAGING_CHUNK_INDEX_OFFSET },
    }).exec();
  }

  async countValidEmbeddingsForVersion(params: {
    ownerId: IdInput;
    documentId: IdInput;
    documentVersionId: IdInput;
    model: string;
    dimensions: number;
  }): Promise<number> {
    return DocumentChunkModel.countDocuments({
      ownerId: toObjectId(params.ownerId, 'ownerId'),
      documentId: toObjectId(params.documentId, 'documentId'),
      documentVersionId: toObjectId(params.documentVersionId, 'documentVersionId'),
      chunkIndex: { $lt: STAGING_CHUNK_INDEX_OFFSET },
      'embeddingMetadata.model': params.model,
      'embeddingMetadata.dimensions': params.dimensions,
      $expr: {
        $and: [
          { $eq: ['$embeddingMetadata.contentHash', '$contentHash'] },
          { $isArray: '$embedding' },
          { $eq: [{ $size: '$embedding' }, params.dimensions] },
        ],
      },
    }).exec();
  }

  async findByVersionForOwner(
    ownerId: IdInput,
    documentVersionId: IdInput,
  ): Promise<DocumentChunkEntity[]> {
    return DocumentChunkModel.find({
      ownerId: toObjectId(ownerId, 'ownerId'),
      documentVersionId: toObjectId(documentVersionId, 'documentVersionId'),
      chunkIndex: { $lt: STAGING_CHUNK_INDEX_OFFSET },
    })
      .sort({ chunkIndex: 1 })
      .exec();
  }

  async deleteByVersionForOwner(ownerId: IdInput, documentVersionId: IdInput): Promise<number> {
    const result = await DocumentChunkModel.deleteMany({
      ownerId: toObjectId(ownerId, 'ownerId'),
      documentVersionId: toObjectId(documentVersionId, 'documentVersionId'),
    }).exec();

    return result.deletedCount;
  }

  async listIdsByDocumentForOwner(
    ownerId: IdInput,
    documentId: IdInput,
  ): Promise<Types.ObjectId[]> {
    const docs = await DocumentChunkModel.find({
      ownerId: toObjectId(ownerId, 'ownerId'),
      documentId: toObjectId(documentId, 'documentId'),
    })
      .select({ _id: 1 })
      .lean()
      .exec();
    return docs.map((doc) => doc._id);
  }

  async deleteByDocumentForOwner(ownerId: IdInput, documentId: IdInput): Promise<number> {
    const result = await DocumentChunkModel.deleteMany({
      ownerId: toObjectId(ownerId, 'ownerId'),
      documentId: toObjectId(documentId, 'documentId'),
    }).exec();

    return result.deletedCount;
  }

  buildRetrievalFilter(
    ownerId: IdInput,
    activeVersionIds: IdInput[],
    documentIds?: IdInput[],
  ): VectorSearchPreFilter {
    return buildVectorSearchPreFilter({
      ownerId,
      documentVersionIds: activeVersionIds,
      documentIds,
    });
  }
}

export const documentChunkRepository = new DocumentChunkRepository();
