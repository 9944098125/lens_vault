import type { DocumentSummary, DocumentVersionSummary } from '@lensvault/shared';
import type { DocumentVersionEntity } from '../document-versions/document-version.model.js';
import type { DocumentEntity } from './document.model.js';

export function toDocumentSummary(doc: DocumentEntity): DocumentSummary {
  return {
    id: doc._id.toString(),
    ownerId: doc.ownerId.toString(),
    title: doc.title,
    originalFileName: doc.originalFileName,
    mimeType: doc.mimeType,
    fileExtension: doc.fileExtension,
    fileSize: doc.fileSize,
    status: doc.status,
    currentVersionId: doc.currentVersionId ? doc.currentVersionId.toString() : null,
    totalPages: doc.totalPages,
    totalChunks: doc.totalChunks,
    wordCount: doc.wordCount ?? 0,
    lastProcessedAt: doc.lastProcessedAt ? doc.lastProcessedAt.toISOString() : null,
    processingError: doc.processingError ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toDocumentVersionSummary(version: DocumentVersionEntity): DocumentVersionSummary {
  return {
    id: version._id.toString(),
    documentId: version.documentId.toString(),
    versionNumber: version.versionNumber,
    originalFileName: version.originalFileName,
    fileSize: version.fileSize,
    mimeType: version.mimeType,
    processingStatus: version.processingStatus,
    extractedTextStatus: version.extractedTextStatus,
    embeddingStatus: version.embeddingStatus,
    totalPages: version.totalPages,
    totalChunks: version.totalChunks,
    wordCount: version.wordCount ?? 0,
    characterCount: version.characterCount ?? 0,
    extractionWarnings: version.extractionWarnings ?? [],
    extractionStartedAt: version.extractionStartedAt
      ? version.extractionStartedAt.toISOString()
      : null,
    extractionCompletedAt: version.extractionCompletedAt
      ? version.extractionCompletedAt.toISOString()
      : null,
    extractionError: version.extractionError ?? null,
    chunkingStartedAt: version.chunkingStartedAt ? version.chunkingStartedAt.toISOString() : null,
    chunkingCompletedAt: version.chunkingCompletedAt
      ? version.chunkingCompletedAt.toISOString()
      : null,
    chunkingError: version.chunkingError ?? null,
    embeddingModel: version.embeddingModel ?? null,
    embeddingDimensions: version.embeddingDimensions ?? null,
    embeddingStartedAt: version.embeddingStartedAt
      ? version.embeddingStartedAt.toISOString()
      : null,
    embeddingCompletedAt: version.embeddingCompletedAt
      ? version.embeddingCompletedAt.toISOString()
      : null,
    embeddingError: version.embeddingError ?? null,
    createdAt: version.createdAt.toISOString(),
    updatedAt: version.updatedAt.toISOString(),
  };
}
