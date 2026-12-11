import {
  type DeleteDocumentResponse,
  type DocumentDetailResponse,
  DocumentStatus,
  type DocumentSummary,
  type DocumentsListQueryInput,
  type PaginatedResponse,
  ProcessingStageStatus,
  VersionProcessingStatus,
} from '@lensvault/shared';
import type { Types } from 'mongoose';
import { ConflictError, NotFoundError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { defaultStorageProvider, type StorageProvider } from '../../integrations/storage/index.js';
import {
  type DocumentChunkingJobRunner,
  documentChunkingJobRunner,
} from '../../jobs/document-chunking.job.js';
import {
  type DocumentEmbeddingJobRunner,
  documentEmbeddingJobRunner,
} from '../../jobs/document-embedding.job.js';
import {
  type DocumentExtractionJobRunner,
  documentExtractionJobRunner,
} from '../../jobs/document-extraction.job.js';
import {
  type ConversationRepository,
  conversationRepository,
} from '../conversations/conversation.repository.js';
import {
  type DocumentChunkRepository,
  documentChunkRepository,
} from '../document-chunks/document-chunk.repository.js';
import {
  type DocumentVersionRepository,
  documentVersionRepository,
} from '../document-versions/document-version.repository.js';
import { type MessageRepository, messageRepository } from '../messages/message.repository.js';
import type { DocumentEntity } from './document.model.js';
import { toDocumentSummary, toDocumentVersionSummary } from './document.mapper.js';
import { type DocumentRepository, documentRepository } from './document.repository.js';
import { cleanupTempFile } from './document-upload.middleware.js';
import { validateUploadedDocumentFile } from './document-validation.js';

export interface UploadedTempFile {
  path: string;
  originalname: string;
  mimetype: string;
}

export interface DocumentServiceDependencies {
  storageProvider?: StorageProvider;
  maxFileSizeBytes?: number;
  documentRepo?: DocumentRepository;
  versionRepo?: DocumentVersionRepository;
  chunkRepo?: DocumentChunkRepository;
  conversationRepo?: ConversationRepository;
  messageRepo?: MessageRepository;
  extractionJobRunner?: DocumentExtractionJobRunner;
  chunkingJobRunner?: DocumentChunkingJobRunner;
  embeddingJobRunner?: DocumentEmbeddingJobRunner;
  autoExtractOnUpload?: boolean;
}

function deriveTitleFromFileName(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^.]+$/, '');
  const normalized = withoutExtension.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return normalized.slice(0, 200) || 'Untitled Document';
}

export class DocumentService {
  private readonly storageProvider: StorageProvider;
  private readonly maxFileSizeBytes: number;
  private readonly documentRepo: DocumentRepository;
  private readonly versionRepo: DocumentVersionRepository;
  private readonly chunkRepo: DocumentChunkRepository;
  private readonly conversationRepo: ConversationRepository;
  private readonly messageRepo: MessageRepository;
  private readonly extractionJobRunner: DocumentExtractionJobRunner;
  private readonly chunkingJobRunner: DocumentChunkingJobRunner;
  private readonly embeddingJobRunner: DocumentEmbeddingJobRunner;
  private readonly autoExtractOnUpload: boolean;

  constructor(deps: DocumentServiceDependencies = {}) {
    this.storageProvider = deps.storageProvider ?? defaultStorageProvider;
    this.maxFileSizeBytes = deps.maxFileSizeBytes ?? env.MAX_FILE_SIZE;
    this.documentRepo = deps.documentRepo ?? documentRepository;
    this.versionRepo = deps.versionRepo ?? documentVersionRepository;
    this.chunkRepo = deps.chunkRepo ?? documentChunkRepository;
    this.conversationRepo = deps.conversationRepo ?? conversationRepository;
    this.messageRepo = deps.messageRepo ?? messageRepository;
    this.extractionJobRunner = deps.extractionJobRunner ?? documentExtractionJobRunner;
    this.chunkingJobRunner = deps.chunkingJobRunner ?? documentChunkingJobRunner;
    this.embeddingJobRunner = deps.embeddingJobRunner ?? documentEmbeddingJobRunner;
    this.autoExtractOnUpload = deps.autoExtractOnUpload ?? env.NODE_ENV !== 'test';
  }

  public async uploadDocument(input: {
    ownerId: Types.ObjectId;
    file: UploadedTempFile;
    title?: string;
  }): Promise<DocumentSummary> {
    const ownerIdString = input.ownerId.toString();

    try {
      const validated = await validateUploadedDocumentFile({
        filePath: input.file.path,
        originalName: input.file.originalname,
        declaredMimeType: input.file.mimetype,
        maxFileSizeBytes: this.maxFileSizeBytes,
      });

      const resolvedTitle =
        input.title?.trim() || deriveTitleFromFileName(validated.originalFileName);
      const storageKey = this.storageProvider.generateStorageKey(
        ownerIdString,
        validated.fileExtension,
      );

      await this.storageProvider.save({
        sourcePath: input.file.path,
        storageKey,
        mimeType: validated.mimeType,
        sizeBytes: validated.fileSize,
      });

      let createdDoc: DocumentEntity | null = null;
      try {
        createdDoc = await this.documentRepo.create({
          ownerId: input.ownerId,
          title: resolvedTitle,
          originalFileName: validated.originalFileName,
          mimeType: validated.mimeType,
          fileExtension: validated.fileExtension,
          fileSize: validated.fileSize,
          storageKey,
          checksum: validated.checksum,
          status: DocumentStatus.UPLOADING,
        });

        const version = await this.versionRepo.create({
          documentId: createdDoc._id,
          ownerId: input.ownerId,
          versionNumber: 1,
          originalFileName: validated.originalFileName,
          storageKey,
          checksum: validated.checksum,
          fileSize: validated.fileSize,
          mimeType: validated.mimeType,
          processingStatus: VersionProcessingStatus.PENDING,
          extractedTextStatus: ProcessingStageStatus.PENDING,
          embeddingStatus: ProcessingStageStatus.PENDING,
        });

        const persistedDoc = await this.documentRepo.setCurrentVersionForOwner(
          createdDoc._id,
          input.ownerId,
          version._id,
          DocumentStatus.UPLOADED,
        );

        if (this.autoExtractOnUpload) {
          this.extractionJobRunner.enqueue({
            ownerId: ownerIdString,
            documentId: persistedDoc._id.toString(),
            versionId: version._id.toString(),
          });
        }

        return toDocumentSummary(persistedDoc);
      } catch (dbError) {
        if (createdDoc) {
          await this.versionRepo
            .deleteByDocumentForOwner(createdDoc._id, input.ownerId)
            .catch(() => undefined);
          await this.documentRepo
            .deleteByIdForOwner(createdDoc._id, input.ownerId)
            .catch(() => undefined);
        }

        try {
          await this.storageProvider.delete(storageKey);
        } catch (cleanupError) {
          logger.error(
            {
              err: cleanupError,
              ownerId: ownerIdString,
              documentId: createdDoc?._id.toString(),
              storageProvider: this.storageProvider.providerName,
            },
            'Failed to clean up stored file after database persistence failure',
          );
        }

        throw dbError;
      }
    } finally {
      await cleanupTempFile(input.file.path);
    }
  }

  public async listDocuments(
    ownerId: Types.ObjectId,
    query: DocumentsListQueryInput,
  ): Promise<PaginatedResponse<DocumentSummary>> {
    const { items, totalItems } = await this.documentRepo.listPaginatedForOwner(ownerId, query);
    const totalPages = totalItems === 0 ? 1 : Math.ceil(totalItems / query.limit);

    return {
      items: items.map(toDocumentSummary),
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

  public async getDocumentById(
    ownerId: Types.ObjectId,
    documentId: string,
  ): Promise<DocumentDetailResponse> {
    const document = await this.documentRepo.findByIdForOwner(documentId, ownerId);
    if (!document) {
      throw new NotFoundError('Document not found');
    }

    const versions = await this.versionRepo.listByDocumentForOwner(document._id, ownerId);

    return {
      document: toDocumentSummary(document),
      versions: versions.map(toDocumentVersionSummary),
    };
  }

  public async deleteDocument(
    ownerId: Types.ObjectId,
    documentId: string,
  ): Promise<DeleteDocumentResponse> {
    // Transition document & versions to DELETING before touching storage so background jobs
    // abort cleanly and failed storage deletions remain retryable.
    const document = await this.documentRepo.markDeletingForOwner(documentId, ownerId);
    await this.versionRepo.markDeletingByDocumentForOwner(document._id, ownerId);
    const versions = await this.versionRepo.listByDocumentForOwner(document._id, ownerId);
    const chunkIds = await this.chunkRepo.listIdsByDocumentForOwner(ownerId, document._id);
    const versionIds = versions.map((version) => version._id);

    const storageKeys = new Set<string>([document.storageKey]);
    for (const version of versions) {
      if (version.storageKey) {
        storageKeys.add(version.storageKey);
      }
      if (version.extractionStorageKey) {
        storageKeys.add(version.extractionStorageKey);
      }
    }

    for (const key of storageKeys) {
      const result = await this.storageProvider.delete(key);
      if (!result.existed) {
        logger.warn(
          {
            ownerId: ownerId.toString(),
            documentId: document._id.toString(),
            storageProvider: this.storageProvider.providerName,
          },
          'Stored document file was already missing during deletion',
        );
      }
    }

    await this.chunkRepo.deleteByDocumentForOwner(ownerId, document._id);
    await this.versionRepo.deleteByDocumentForOwner(document._id, ownerId);
    await this.conversationRepo.removeDocumentReferenceForOwner(ownerId, document._id);
    await this.messageRepo.scrubDeletedDocumentReferencesForOwner({
      ownerId,
      documentId: document._id,
      versionIds,
      chunkIds,
    });
    await this.documentRepo.deleteByIdForOwner(document._id, ownerId);

    return {
      deleted: true,
      documentId: document._id.toString(),
    };
  }

  public async triggerExtraction(
    ownerId: Types.ObjectId,
    documentId: string,
  ): Promise<{ queued: boolean; document: DocumentSummary }> {
    const document = await this.documentRepo.findByIdForOwner(documentId, ownerId);
    if (!document) {
      throw new NotFoundError('Document not found');
    }

    if (document.status === DocumentStatus.DELETING || document.status === DocumentStatus.DELETED) {
      throw new ConflictError('Cannot extract text from a document being deleted');
    }

    if (
      document.status === DocumentStatus.EXTRACTING ||
      document.status === DocumentStatus.CHUNKING ||
      document.status === DocumentStatus.EMBEDDING
    ) {
      throw new ConflictError('Document processing is already in progress for this document');
    }

    const queued = this.extractionJobRunner.enqueue({
      ownerId: ownerId.toString(),
      documentId: document._id.toString(),
      ...(document.currentVersionId ? { versionId: document.currentVersionId.toString() } : {}),
    });

    return {
      queued,
      document: toDocumentSummary(document),
    };
  }

  public async triggerChunking(
    ownerId: Types.ObjectId,
    documentId: string,
  ): Promise<{ queued: boolean; document: DocumentSummary }> {
    const document = await this.documentRepo.findByIdForOwner(documentId, ownerId);
    if (!document) {
      throw new NotFoundError('Document not found');
    }

    if (document.status === DocumentStatus.DELETING || document.status === DocumentStatus.DELETED) {
      throw new ConflictError('Cannot chunk a document being deleted');
    }

    if (
      document.status === DocumentStatus.EXTRACTING ||
      document.status === DocumentStatus.CHUNKING ||
      document.status === DocumentStatus.EMBEDDING
    ) {
      throw new ConflictError('Document processing is already in progress for this document');
    }

    if (
      document.status === DocumentStatus.UPLOADING ||
      document.status === DocumentStatus.UPLOADED ||
      document.status === DocumentStatus.EXTRACTION_FAILED
    ) {
      throw new ConflictError('Text extraction must succeed before chunking this document');
    }

    const queued = this.chunkingJobRunner.enqueue({
      ownerId: ownerId.toString(),
      documentId: document._id.toString(),
      ...(document.currentVersionId ? { versionId: document.currentVersionId.toString() } : {}),
    });

    return {
      queued,
      document: toDocumentSummary(document),
    };
  }

  public async triggerEmbedding(
    ownerId: Types.ObjectId,
    documentId: string,
  ): Promise<{ queued: boolean; document: DocumentSummary }> {
    const document = await this.documentRepo.findByIdForOwner(documentId, ownerId);
    if (!document) {
      throw new NotFoundError('Document not found');
    }

    if (document.status === DocumentStatus.DELETING || document.status === DocumentStatus.DELETED) {
      throw new ConflictError('Cannot embed a document being deleted');
    }

    if (
      document.status === DocumentStatus.EXTRACTING ||
      document.status === DocumentStatus.CHUNKING ||
      document.status === DocumentStatus.EMBEDDING
    ) {
      throw new ConflictError('Document processing is already in progress for this document');
    }

    if (
      document.status === DocumentStatus.UPLOADING ||
      document.status === DocumentStatus.UPLOADED ||
      document.status === DocumentStatus.EXTRACTED ||
      document.status === DocumentStatus.EXTRACTION_FAILED ||
      document.status === DocumentStatus.CHUNKING_FAILED
    ) {
      throw new ConflictError('Document must be chunked before embeddings can be generated');
    }

    const queued = this.embeddingJobRunner.enqueue({
      ownerId: ownerId.toString(),
      documentId: document._id.toString(),
      ...(document.currentVersionId ? { versionId: document.currentVersionId.toString() } : {}),
    });

    return {
      queued,
      document: toDocumentSummary(document),
    };
  }
}

export const documentService = new DocumentService();
