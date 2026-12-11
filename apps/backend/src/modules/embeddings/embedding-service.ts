import { DocumentStatus, ErrorCode } from '@lensvault/shared';
import { ConflictError, NotFoundError } from '../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../common/utils/object-id.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { OpenAIEmbeddingProvider } from '../../integrations/ai/openai-embedding.provider.js';
import {
  type ChunkForEmbedding,
  type DocumentChunkRepository,
  documentChunkRepository,
} from '../document-chunks/document-chunk.repository.js';
import {
  type DocumentVersionRepository,
  documentVersionRepository,
} from '../document-versions/document-version.repository.js';
import { type DocumentRepository, documentRepository } from '../documents/document.repository.js';
import { EmbeddingError } from './embedding-errors.js';
import { executeWithEmbeddingRetry } from './embedding-retry.js';
import type { EmbeddingJobSummary, EmbeddingProvider } from './embedding-types.js';
import { validateEmbeddingBatchResponse } from './embedding-validation.js';

export interface DocumentEmbeddingServiceDependencies {
  provider?: EmbeddingProvider;
  documentRepo?: DocumentRepository;
  versionRepo?: DocumentVersionRepository;
  chunkRepo?: DocumentChunkRepository;
  batchSize?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

function isChunkEmbeddingCurrent(
  chunk: ChunkForEmbedding,
  model: string,
  dimensions: number,
): boolean {
  if (!chunk.embeddingMetadata) {
    return false;
  }

  return (
    chunk.embeddingLength === dimensions &&
    chunk.embeddingMetadata.model === model &&
    chunk.embeddingMetadata.dimensions === dimensions &&
    chunk.embeddingMetadata.contentHash === chunk.contentHash
  );
}

function toSafeEmbeddingError(error: unknown): EmbeddingError {
  if (error instanceof EmbeddingError) {
    return error;
  }

  if (error instanceof NotFoundError || error instanceof ConflictError) {
    return new EmbeddingError({
      reason: error instanceof ConflictError ? 'CONCURRENT_EMBEDDING' : 'NO_CHUNKS_FOUND',
      message: error.message,
      statusCode: error.statusCode,
      code: error.code,
    });
  }

  return new EmbeddingError({
    reason: 'PERSISTENCE_FAILED',
    message: 'Embedding generation failed while processing or persisting vectors',
    statusCode: 500,
    code: ErrorCode.INTERNAL_ERROR,
    isOperational: false,
  });
}

export class DocumentEmbeddingService {
  private provider?: EmbeddingProvider;
  private readonly documentRepo: DocumentRepository;
  private readonly versionRepo: DocumentVersionRepository;
  private readonly chunkRepo: DocumentChunkRepository;
  private readonly batchSize: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly sleep?: (ms: number) => Promise<void>;

  constructor(deps: DocumentEmbeddingServiceDependencies = {}) {
    this.provider = deps.provider;
    this.documentRepo = deps.documentRepo ?? documentRepository;
    this.versionRepo = deps.versionRepo ?? documentVersionRepository;
    this.chunkRepo = deps.chunkRepo ?? documentChunkRepository;
    this.batchSize = Math.max(1, deps.batchSize ?? env.EMBEDDING_BATCH_SIZE);
    this.maxRetries = Math.max(0, deps.maxRetries ?? env.EMBEDDING_MAX_RETRIES);
    this.retryBaseDelayMs = Math.max(
      50,
      deps.retryBaseDelayMs ?? env.EMBEDDING_RETRY_BASE_DELAY_MS,
    );
    this.sleep = deps.sleep;
  }

  private getProvider(): EmbeddingProvider {
    if (!this.provider) {
      this.provider = new OpenAIEmbeddingProvider();
    }
    return this.provider;
  }

  public async embedDocumentVersion(params: {
    ownerId: IdInput;
    documentId: IdInput;
    versionId?: IdInput;
    batchSize?: number;
  }): Promise<EmbeddingJobSummary> {
    const ownerObjectId = toObjectId(params.ownerId, 'ownerId');
    const ownerIdString = ownerObjectId.toString();

    const document = await this.documentRepo.findByIdForOwner(params.documentId, ownerObjectId);
    if (!document) {
      throw new NotFoundError('Document not found');
    }

    if (document.status === DocumentStatus.DELETING || document.status === DocumentStatus.DELETED) {
      throw new ConflictError('Cannot generate embeddings for a document being deleted');
    }

    const targetVersionId = params.versionId ?? document.currentVersionId?.toString();
    if (!targetVersionId) {
      throw new EmbeddingError({
        reason: 'CHUNKING_NOT_READY',
        message: 'Document has no active version ready for embedding generation',
        statusCode: 409,
        code: ErrorCode.CONFLICT,
      });
    }

    const targetVersion = await this.versionRepo.findByIdForOwner(targetVersionId, ownerObjectId);
    if (!targetVersion || targetVersion.documentId.toString() !== document._id.toString()) {
      throw new NotFoundError('Document version not found for this document and owner');
    }

    const claimedVersion = await this.versionRepo.claimForEmbedding(
      targetVersion._id,
      ownerObjectId,
    );
    if (!claimedVersion) {
      if (targetVersion.processingStatus === 'embedding') {
        throw new ConflictError('Embedding generation is already in progress for this document');
      }
      throw new EmbeddingError({
        reason: 'CHUNKING_NOT_READY',
        message: 'Document chunking must complete before embeddings can be generated',
        statusCode: 409,
        code: ErrorCode.CONFLICT,
      });
    }

    const isCurrentVersion =
      document.currentVersionId?.toString() === claimedVersion._id.toString();
    if (isCurrentVersion) {
      await this.documentRepo.updateExtractionStateForOwner(document._id, ownerObjectId, {
        status: DocumentStatus.EMBEDDING,
        processingError: null,
      });
    }

    let resolvedModel: string | undefined;
    let resolvedDimensions: number | undefined;

    try {
      const provider = this.getProvider();
      resolvedModel = provider.model;
      resolvedDimensions = provider.dimensions;

      if (resolvedDimensions !== env.EMBEDDING_DIMENSIONS) {
        throw new EmbeddingError({
          reason: 'DIMENSION_MISMATCH',
          message: `Configured provider dimensions (${resolvedDimensions}) do not match stored schema EMBEDDING_DIMENSIONS (${env.EMBEDDING_DIMENSIONS})`,
          statusCode: 500,
          code: ErrorCode.INTERNAL_ERROR,
          isRetryable: false,
        });
      }

      const effectiveBatchSize = Math.max(1, params.batchSize ?? this.batchSize);
      let afterChunkIndex = -1;
      let totalSeenChunks = 0;
      let embeddedChunks = 0;
      let skippedChunks = 0;

      for (;;) {
        const pageChunks = await this.chunkRepo.findBatchForEmbedding({
          ownerId: ownerObjectId,
          documentId: document._id,
          documentVersionId: claimedVersion._id,
          afterChunkIndex,
          limit: effectiveBatchSize,
        });

        if (pageChunks.length === 0) {
          break;
        }

        totalSeenChunks += pageChunks.length;
        const lastChunk = pageChunks[pageChunks.length - 1];
        if (lastChunk) {
          afterChunkIndex = lastChunk.chunkIndex;
        }

        const staleChunks: ChunkForEmbedding[] = [];
        for (const chunk of pageChunks) {
          if (isChunkEmbeddingCurrent(chunk, resolvedModel, resolvedDimensions)) {
            skippedChunks += 1;
          } else {
            staleChunks.push(chunk);
          }
        }

        if (staleChunks.length > 0) {
          const texts = staleChunks.map((chunk) => chunk.content);
          const rawVectors = await executeWithEmbeddingRetry(() => provider.embedDocuments(texts), {
            maxRetries: this.maxRetries,
            baseDelayMs: this.retryBaseDelayMs,
            sleep: this.sleep,
          });

          const validVectors = validateEmbeddingBatchResponse(
            rawVectors,
            staleChunks.length,
            resolvedDimensions,
          );

          const generatedAt = new Date();
          const updates = staleChunks.map((chunk, index) => {
            const vector = validVectors[index];
            if (!vector) {
              throw new EmbeddingError({
                reason: 'INVALID_EMBEDDING_RESPONSE',
                message: 'Missing aligned embedding vector in validated batch response',
              });
            }
            return {
              chunkId: chunk._id,
              embedding: vector,
              embeddingMetadata: {
                model: resolvedModel ?? provider.model,
                dimensions: resolvedDimensions ?? provider.dimensions,
                contentHash: chunk.contentHash,
                generatedAt,
              },
            };
          });

          const matchedCount = await this.chunkRepo.saveBatchEmbeddingsForOwner({
            ownerId: ownerObjectId,
            documentId: document._id,
            documentVersionId: claimedVersion._id,
            updates,
          });

          if (matchedCount !== staleChunks.length) {
            throw new EmbeddingError({
              reason: 'PERSISTENCE_FAILED',
              message: 'Failed to persist embeddings for every chunk in batch',
              statusCode: 500,
              code: ErrorCode.DATABASE_ERROR,
            });
          }

          embeddedChunks += staleChunks.length;
        }

        if (pageChunks.length < effectiveBatchSize) {
          break;
        }
      }

      if (totalSeenChunks === 0) {
        throw new EmbeddingError({
          reason: 'NO_CHUNKS_FOUND',
          message: 'No persisted chunks found for embedding generation',
          statusCode: 422,
          code: ErrorCode.VALIDATION_ERROR,
        });
      }

      const [persistedCount, validCount] = await Promise.all([
        this.chunkRepo.countTotalChunksForVersion({
          ownerId: ownerObjectId,
          documentId: document._id,
          documentVersionId: claimedVersion._id,
        }),
        this.chunkRepo.countValidEmbeddingsForVersion({
          ownerId: ownerObjectId,
          documentId: document._id,
          documentVersionId: claimedVersion._id,
          model: resolvedModel,
          dimensions: resolvedDimensions,
        }),
      ]);

      if (validCount !== persistedCount || persistedCount === 0) {
        throw new EmbeddingError({
          reason: 'PERSISTENCE_FAILED',
          message: 'Embedding verification failed: some chunks lack valid persisted vectors',
          statusCode: 500,
          code: ErrorCode.INTERNAL_ERROR,
        });
      }

      await this.versionRepo.markEmbeddingSucceeded(claimedVersion._id, ownerObjectId, {
        model: resolvedModel,
        dimensions: resolvedDimensions,
      });

      if (isCurrentVersion) {
        await this.documentRepo.updateExtractionStateForOwner(document._id, ownerObjectId, {
          status: DocumentStatus.INDEXED,
          lastProcessedAt: new Date(),
          processingError: null,
        });
      }

      logger.info(
        {
          ownerId: ownerIdString,
          documentId: document._id.toString(),
          versionId: claimedVersion._id.toString(),
          totalChunks: persistedCount,
          embeddedChunks,
          skippedChunks,
          model: resolvedModel,
          dimensions: resolvedDimensions,
        },
        'Document chunk embeddings generated and indexed',
      );

      return {
        documentId: document._id.toString(),
        documentVersionId: claimedVersion._id.toString(),
        ownerId: ownerIdString,
        totalChunks: persistedCount,
        embeddedChunks,
        skippedChunks,
        model: resolvedModel,
        dimensions: resolvedDimensions,
      };
    } catch (error) {
      const safeError = toSafeEmbeddingError(error);

      await this.versionRepo
        .markEmbeddingFailed(claimedVersion._id, ownerObjectId, {
          embeddingError: safeError.message.slice(0, 1000),
          ...(resolvedModel !== undefined ? { model: resolvedModel } : {}),
          ...(resolvedDimensions !== undefined ? { dimensions: resolvedDimensions } : {}),
        })
        .catch(() => undefined);

      if (isCurrentVersion) {
        await this.documentRepo
          .updateExtractionStateForOwner(document._id, ownerObjectId, {
            status: DocumentStatus.EMBEDDING_FAILED,
            lastProcessedAt: new Date(),
            processingError: safeError.message.slice(0, 1000),
          })
          .catch(() => undefined);
      }

      logger.warn(
        {
          ownerId: ownerIdString,
          documentId: document._id.toString(),
          versionId: claimedVersion._id.toString(),
          reason: safeError.reason,
          isRetryable: safeError.isRetryable,
        },
        'Document embedding generation failed safely',
      );

      throw safeError;
    }
  }
}

export const documentEmbeddingService = new DocumentEmbeddingService();
