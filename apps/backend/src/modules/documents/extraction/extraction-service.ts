import { DocumentStatus, ErrorCode, VersionProcessingStatus } from '@lensvault/shared';
import crypto from 'node:crypto';
import { ConflictError, NotFoundError } from '../../../common/errors/app-error.js';
import { type IdInput, toObjectId } from '../../../common/utils/object-id.js';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import {
  defaultStorageProvider,
  type StorageProvider,
} from '../../../integrations/storage/index.js';
import {
  type DocumentVersionRepository,
  documentVersionRepository,
} from '../../document-versions/document-version.repository.js';
import { type DocumentRepository, documentRepository } from '../document.repository.js';
import { defaultExtractorRegistry, type DocumentExtractorRegistry } from './extract-document.js';
import { ExtractionError } from './extraction-errors.js';
import type { ExtractionResult } from './extraction-types.js';

const EXTRACTION_OUTPUT_SCHEMA_VERSION = 1;

export interface DocumentExtractionServiceDependencies {
  storageProvider?: StorageProvider;
  extractorRegistry?: DocumentExtractorRegistry;
  documentRepo?: DocumentRepository;
  versionRepo?: DocumentVersionRepository;
  timeoutMs?: number;
  maxPages?: number;
}

function toSafeExtractionError(error: unknown): ExtractionError {
  if (error instanceof ExtractionError) {
    return error;
  }

  if (error instanceof NotFoundError) {
    return new ExtractionError({
      reason: 'MISSING_STORED_FILE',
      message: error.message,
      statusCode: 404,
      code: ErrorCode.NOT_FOUND,
    });
  }

  return new ExtractionError({
    reason: 'PARSER_ERROR',
    message: 'Document text extraction failed unexpectedly',
    statusCode: 500,
    code: ErrorCode.INTERNAL_ERROR,
    isOperational: false,
  });
}

async function runWithTimeout<T>(
  work: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(
        new ExtractionError({
          reason: 'EXTRACTION_TIMEOUT',
          message: `Document extraction exceeded timeout of ${timeoutMs}ms`,
          statusCode: 504,
          code: ErrorCode.SERVICE_UNAVAILABLE,
        }),
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([work(controller.signal), timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export class DocumentExtractionService {
  private readonly storageProvider: StorageProvider;
  private readonly extractorRegistry: DocumentExtractorRegistry;
  private readonly documentRepo: DocumentRepository;
  private readonly versionRepo: DocumentVersionRepository;
  private readonly timeoutMs: number;
  private readonly maxPages: number;

  constructor(deps: DocumentExtractionServiceDependencies = {}) {
    this.storageProvider = deps.storageProvider ?? defaultStorageProvider;
    this.extractorRegistry = deps.extractorRegistry ?? defaultExtractorRegistry;
    this.documentRepo = deps.documentRepo ?? documentRepository;
    this.versionRepo = deps.versionRepo ?? documentVersionRepository;
    this.timeoutMs = deps.timeoutMs ?? env.EXTRACTION_TIMEOUT_MS;
    this.maxPages = deps.maxPages ?? env.EXTRACTION_MAX_PAGES;
  }

  public async extractDocumentVersion(params: {
    ownerId: IdInput;
    documentId: IdInput;
    versionId?: IdInput;
  }): Promise<ExtractionResult> {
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

    const previousExtractionStorageKey = existingVersion.extractionStorageKey ?? null;

    const claimedVersion = await this.versionRepo.claimForExtraction(
      existingVersion._id,
      ownerObjectId,
    );
    if (!claimedVersion) {
      if (existingVersion.processingStatus === VersionProcessingStatus.EXTRACTING) {
        throw new ConflictError('Text extraction is already in progress for this document version');
      }
      throw new ConflictError('Document version is not in an extractable state');
    }

    const isCurrentVersion =
      document.currentVersionId?.toString() === claimedVersion._id.toString();

    if (isCurrentVersion) {
      await this.documentRepo.updateExtractionStateForOwner(document._id, ownerObjectId, {
        status: DocumentStatus.EXTRACTING,
        processingError: null,
      });
    }

    try {
      let rawBuffer: Buffer | null = null;
      try {
        rawBuffer = await this.storageProvider.readBuffer(claimedVersion.storageKey);
      } catch (readError) {
        if (readError instanceof NotFoundError) {
          throw new ExtractionError({
            reason: 'MISSING_STORED_FILE',
            message: 'Stored source file could not be located for extraction',
            statusCode: 404,
            code: ErrorCode.NOT_FOUND,
          });
        }
        throw new ExtractionError({
          reason: 'STORAGE_READ_FAILED',
          message: 'Failed to read stored source file for extraction',
          statusCode: 500,
          code: ErrorCode.INTERNAL_ERROR,
          isOperational: false,
        });
      }

      const extractor = this.extractorRegistry.getExtractorForMimeType(claimedVersion.mimeType);
      const bufferForExtraction = rawBuffer;
      rawBuffer = null;

      const result = await runWithTimeout(
        (signal) =>
          extractor.extract({
            documentId: document._id.toString(),
            versionId: claimedVersion._id.toString(),
            mimeType: claimedVersion.mimeType,
            fileExtension: document.fileExtension,
            buffer: bufferForExtraction,
            maxPages: this.maxPages,
            signal,
          }),
        this.timeoutMs,
      );

      const extractionStorageKey = `${ownerIdString}/ext-${crypto.randomUUID()}.json`;
      const serialized = Buffer.from(JSON.stringify(result), 'utf8');

      await this.storageProvider.saveBuffer({
        content: serialized,
        storageKey: extractionStorageKey,
        mimeType: 'application/json',
      });

      try {
        const updatedVersion = await this.versionRepo.markExtractionSucceeded(
          claimedVersion._id,
          ownerObjectId,
          {
            extractionStorageKey,
            extractionVersion: EXTRACTION_OUTPUT_SCHEMA_VERSION,
            totalPages: result.metadata.pageCount ?? 0,
            wordCount: result.metadata.wordCount,
            characterCount: result.metadata.characterCount,
            extractionWarnings: result.warnings,
          },
        );

        if (!updatedVersion) {
          await this.storageProvider.delete(extractionStorageKey).catch(() => undefined);
          throw new NotFoundError('Document or version is being deleted');
        }

        if (isCurrentVersion) {
          const updatedDoc = await this.documentRepo.updateExtractionStateForOwner(
            document._id,
            ownerObjectId,
            {
              status: DocumentStatus.EXTRACTED,
              totalPages: result.metadata.pageCount ?? 0,
              wordCount: result.metadata.wordCount,
              lastProcessedAt: result.metadata.extractedAt,
              processingError: null,
            },
          );
          if (!updatedDoc) {
            await this.storageProvider.delete(extractionStorageKey).catch(() => undefined);
            throw new NotFoundError('Document was deleted during extraction');
          }
        }
      } catch (persistError) {
        if (persistError instanceof NotFoundError) {
          throw persistError;
        }
        await this.storageProvider.delete(extractionStorageKey).catch((cleanupErr: unknown) => {
          logger.error(
            {
              reason: cleanupErr instanceof Error ? cleanupErr.message : 'cleanup_failed',
              ownerId: ownerIdString,
              documentId: document._id.toString(),
              versionId: claimedVersion._id.toString(),
            },
            'Failed to remove orphaned extraction artifact after database update failure',
          );
        });
        throw new ExtractionError({
          reason: 'PERSISTENCE_FAILED',
          message: 'Failed to persist extraction status to database',
          statusCode: 500,
          code: ErrorCode.DATABASE_ERROR,
          isOperational: false,
        });
      }

      if (previousExtractionStorageKey && previousExtractionStorageKey !== extractionStorageKey) {
        await this.storageProvider.delete(previousExtractionStorageKey).catch(() => undefined);
      }

      logger.info(
        {
          ownerId: ownerIdString,
          documentId: document._id.toString(),
          versionId: claimedVersion._id.toString(),
          fileType: result.fileType,
          pageCount: result.metadata.pageCount ?? 0,
          wordCount: result.metadata.wordCount,
          warningsCount: result.warnings.length,
        },
        'Document text extraction completed',
      );

      return result;
    } catch (error) {
      const safeError = toSafeExtractionError(error);

      await Promise.all([
        this.versionRepo
          .markExtractionFailed(claimedVersion._id, ownerObjectId, {
            extractionError: safeError.message.slice(0, 1000),
            ...(safeError.warnings.length > 0 ? { extractionWarnings: safeError.warnings } : {}),
          })
          .catch(() => undefined),
        ...(isCurrentVersion
          ? [
              this.documentRepo
                .updateExtractionStateForOwner(document._id, ownerObjectId, {
                  status: DocumentStatus.EXTRACTION_FAILED,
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
        'Document text extraction failed',
      );

      throw safeError;
    }
  }

  public async readPersistedExtraction(params: {
    ownerId: IdInput;
    documentId: IdInput;
    versionId?: IdInput;
  }): Promise<ExtractionResult> {
    const ownerObjectId = toObjectId(params.ownerId, 'ownerId');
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

    const version = await this.versionRepo.findByIdForOwner(targetVersionId, ownerObjectId);
    if (
      !version ||
      version.documentId.toString() !== document._id.toString() ||
      !version.extractionStorageKey
    ) {
      throw new NotFoundError('Extracted document content is not available');
    }

    const rawJson = await this.storageProvider.readBuffer(version.extractionStorageKey);
    const parsed = JSON.parse(rawJson.toString('utf8')) as ExtractionResult;
    return {
      ...parsed,
      metadata: {
        ...parsed.metadata,
        extractedAt: new Date(parsed.metadata.extractedAt),
      },
    };
  }
}

export const documentExtractionService = new DocumentExtractionService();
