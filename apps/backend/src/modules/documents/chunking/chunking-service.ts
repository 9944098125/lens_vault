import {
  DocumentStatus,
  ErrorCode,
  ProcessingStageStatus,
  VersionProcessingStatus,
} from '@lensvault/shared';
import { ConflictError, NotFoundError } from '../../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../../common/utils/object-id.js';
import { logger } from '../../../config/logger.js';
import {
  type CreateDocumentChunkInput,
  type DocumentChunkRepository,
  documentChunkRepository,
} from '../../document-chunks/document-chunk.repository.js';
import {
  type DocumentVersionRepository,
  documentVersionRepository,
} from '../../document-versions/document-version.repository.js';
import { type DocumentRepository, documentRepository } from '../document.repository.js';
import {
  type DocumentExtractionService,
  documentExtractionService,
} from '../extraction/extraction-service.js';
import { chunkExtractedDocument } from './chunk-document.js';
import { resolveChunkingConfig } from './chunking-config.js';
import { ChunkingError } from './chunking-errors.js';
import type { ChunkingConfig, ChunkingResult, TokenEstimator } from './chunking-types.js';

export interface DocumentChunkingServiceDependencies {
  extractionService?: DocumentExtractionService;
  documentRepo?: DocumentRepository;
  versionRepo?: DocumentVersionRepository;
  chunkRepo?: DocumentChunkRepository;
  defaultConfig?: Partial<ChunkingConfig>;
  tokenEstimator?: TokenEstimator;
}

function toSafeChunkingError(error: unknown): ChunkingError {
  if (error instanceof ChunkingError) {
    return error;
  }

  if (error instanceof NotFoundError) {
    return new ChunkingError({
      reason: 'MISSING_EXTRACTION_ARTIFACT',
      message: 'Extracted document content could not be found for chunking',
      statusCode: 404,
      code: ErrorCode.NOT_FOUND,
    });
  }

  return new ChunkingError({
    reason: 'PERSISTENCE_FAILED',
    message: 'Document chunking failed while processing or persisting chunks',
    statusCode: 500,
    code: ErrorCode.INTERNAL_ERROR,
    isOperational: false,
  });
}

export class DocumentChunkingService {
  private readonly extractionService: DocumentExtractionService;
  private readonly documentRepo: DocumentRepository;
  private readonly versionRepo: DocumentVersionRepository;
  private readonly chunkRepo: DocumentChunkRepository;
  private readonly defaultConfig?: Partial<ChunkingConfig>;
  private readonly tokenEstimator?: TokenEstimator;

  constructor(deps: DocumentChunkingServiceDependencies = {}) {
    this.extractionService = deps.extractionService ?? documentExtractionService;
    this.documentRepo = deps.documentRepo ?? documentRepository;
    this.versionRepo = deps.versionRepo ?? documentVersionRepository;
    this.chunkRepo = deps.chunkRepo ?? documentChunkRepository;
    this.defaultConfig = deps.defaultConfig;
    this.tokenEstimator = deps.tokenEstimator;
  }

  public async chunkDocumentVersion(params: {
    ownerId: IdInput;
    documentId: IdInput;
    versionId?: IdInput;
    config?: Partial<ChunkingConfig>;
  }): Promise<ChunkingResult> {
    const ownerObjectId = toObjectId(params.ownerId, 'ownerId');
    const ownerIdString = ownerObjectId.toString();

    const document = await this.documentRepo.findByIdForOwner(params.documentId, ownerObjectId);
    if (!document) {
      throw new NotFoundError('Document not found');
    }

    const targetVersionId = params.versionId
      ? toObjectId(params.versionId, 'documentVersionId')
      : document.currentVersionId;
    if (!targetVersionId) {
      throw new NotFoundError('Document version not found');
    }

    const existingVersion = await this.versionRepo.findByIdForOwner(targetVersionId, ownerObjectId);
    if (!existingVersion || existingVersion.documentId.toString() !== document._id.toString()) {
      throw new NotFoundError('Document version not found');
    }

    if (
      existingVersion.extractedTextStatus !== ProcessingStageStatus.COMPLETED ||
      !existingVersion.extractionStorageKey
    ) {
      if (existingVersion.processingStatus === VersionProcessingStatus.CHUNKING) {
        throw new ConflictError(
          'Document chunking is already in progress for this document version',
        );
      }
      throw new ChunkingError({
        reason: 'EXTRACTION_NOT_READY',
        message: 'Text extraction must complete successfully before chunking can begin',
        statusCode: 409,
        code: ErrorCode.CONFLICT,
      });
    }

    const claimedVersion = await this.versionRepo.claimForChunking(
      existingVersion._id,
      ownerObjectId,
    );
    if (!claimedVersion) {
      if (existingVersion.processingStatus === VersionProcessingStatus.CHUNKING) {
        throw new ConflictError(
          'Document chunking is already in progress for this document version',
        );
      }
      throw new ChunkingError({
        reason: 'EXTRACTION_NOT_READY',
        message: 'Document version is not eligible for chunking',
        statusCode: 409,
        code: ErrorCode.CONFLICT,
      });
    }

    const isCurrentVersion =
      document.currentVersionId?.toString() === claimedVersion._id.toString();

    if (isCurrentVersion) {
      await this.documentRepo.updateExtractionStateForOwner(document._id, ownerObjectId, {
        status: DocumentStatus.CHUNKING,
        processingError: null,
      });
    }

    try {
      const resolvedConfig = resolveChunkingConfig(params.config ?? this.defaultConfig);

      const extraction = await this.extractionService.readPersistedExtraction({
        ownerId: ownerObjectId,
        documentId: document._id,
        versionId: claimedVersion._id,
      });

      const chunkingResult = chunkExtractedDocument({
        extraction,
        documentId: document._id.toString(),
        documentVersionId: claimedVersion._id.toString(),
        ownerId: ownerIdString,
        config: resolvedConfig,
        tokenEstimator: this.tokenEstimator,
      });

      const repoInputs: CreateDocumentChunkInput[] = chunkingResult.chunks.map((chunk) => ({
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        contentHash: chunk.contentHash,
        tokenCount: chunk.tokenCount,
        pageNumber: chunk.metadata.pageStart ?? null,
        pageRange:
          chunk.metadata.pageStart !== undefined && chunk.metadata.pageEnd !== undefined
            ? { start: chunk.metadata.pageStart, end: chunk.metadata.pageEnd }
            : null,
        metadata: {
          sourceType: chunk.metadata.sourceType,
          containsTable: chunk.metadata.containsTable,
          sectionTitle: chunk.metadata.sectionTitle ?? null,
          headingPath: chunk.metadata.headingPath,
          sourcePage: chunk.metadata.pageStart ?? null,
          chunkType: chunk.metadata.chunkType,
          extractionMethod: chunk.metadata.extractionMethod,
        },
      }));

      await this.chunkRepo.replaceForVersionSafely(
        ownerObjectId,
        document._id,
        claimedVersion._id,
        repoInputs,
      );

      const updatedVersion = await this.versionRepo.markChunkingSucceeded(
        claimedVersion._id,
        ownerObjectId,
        {
          totalChunks: chunkingResult.totalChunks,
        },
      );

      if (!updatedVersion) {
        await this.chunkRepo
          .deleteByVersionForOwner(ownerObjectId, claimedVersion._id)
          .catch(() => undefined);
        throw new ChunkingError({
          reason: 'PERSISTENCE_FAILED',
          message: 'Document or version is being deleted during chunking',
          statusCode: 404,
          code: ErrorCode.NOT_FOUND,
        });
      }

      if (isCurrentVersion) {
        await this.documentRepo.updateExtractionStateForOwner(document._id, ownerObjectId, {
          status: DocumentStatus.CHUNKED,
          totalChunks: chunkingResult.totalChunks,
          lastProcessedAt: new Date(),
          processingError: null,
        });
      }

      logger.info(
        {
          ownerId: ownerIdString,
          documentId: document._id.toString(),
          versionId: claimedVersion._id.toString(),
          totalChunks: chunkingResult.totalChunks,
          totalTokens: chunkingResult.totalTokens,
        },
        'Document chunking completed',
      );

      return chunkingResult;
    } catch (error) {
      const safeError = toSafeChunkingError(error);

      await Promise.all([
        this.versionRepo
          .markChunkingFailed(claimedVersion._id, ownerObjectId, {
            chunkingError: safeError.message.slice(0, 1000),
          })
          .catch(() => undefined),
        ...(isCurrentVersion
          ? [
              this.documentRepo
                .updateExtractionStateForOwner(document._id, ownerObjectId, {
                  status: DocumentStatus.CHUNKING_FAILED,
                  processingError: safeError.message.slice(0, 1000),
                  lastProcessedAt: new Date(),
                })
                .catch(() => undefined),
            ]
          : []),
      ]);

      logger.warn(
        {
          ownerId: ownerIdString,
          documentId: document._id.toString(),
          versionId: claimedVersion._id.toString(),
          reason: safeError.reason,
          statusCode: safeError.statusCode,
        },
        'Document chunking failed',
      );

      throw safeError;
    }
  }
}

export const documentChunkingService = new DocumentChunkingService();
