import { z } from 'zod';
import {
  ALLOWED_DOCUMENT_EXTENSIONS,
  ALLOWED_DOCUMENT_MIME_TYPES,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_PAGINATION_LIMIT,
  DEFAULT_PAGINATION_PAGE,
  MAX_PAGINATION_LIMIT,
} from '../constants/index.js';
import { DocumentStatus } from '../enums/index.js';
import { objectIdSchema } from './common.js';

export const documentMetadataSchema = z.object({
  title: z.string().trim().min(1, 'Document title is required').max(200),
  originalFileName: z.string().trim().min(1).max(255),
  mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES),
  fileExtension: z.enum(ALLOWED_DOCUMENT_EXTENSIONS),
  fileSize: z.number().int().positive().max(DEFAULT_MAX_FILE_SIZE_BYTES),
  status: z.enum(DocumentStatus),
});

export const documentIdParamSchema = z.object({
  documentId: objectIdSchema,
});

export const documentsListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(DEFAULT_PAGINATION_PAGE),
  limit: z.coerce.number().int().min(1).max(MAX_PAGINATION_LIMIT).default(DEFAULT_PAGINATION_LIMIT),
  search: z.string().trim().max(120).optional(),
  fileType: z.enum(['all', ...ALLOWED_DOCUMENT_EXTENSIONS]).default('all'),
  status: z
    .enum([
      'all',
      DocumentStatus.UPLOADING,
      DocumentStatus.UPLOADED,
      DocumentStatus.EXTRACTING,
      DocumentStatus.EXTRACTED,
      DocumentStatus.EXTRACTION_FAILED,
      DocumentStatus.CHUNKING,
      DocumentStatus.CHUNKED,
      DocumentStatus.CHUNKING_FAILED,
      DocumentStatus.EMBEDDING,
      DocumentStatus.INDEXED,
      DocumentStatus.EMBEDDING_FAILED,
      DocumentStatus.PROCESSING,
      DocumentStatus.READY,
      DocumentStatus.FAILED,
      DocumentStatus.DELETING,
    ])
    .default('all'),
  sort: z.enum(['newest', 'oldest', 'title_asc', 'size_desc']).default('newest'),
});

export const uploadDocumentBodySchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Document title cannot be empty')
    .max(200, 'Document title cannot exceed 200 characters')
    .optional(),
});

export const citationReferenceSchema = z.object({
  documentId: z.string().min(1),
  documentVersionId: z.string().min(1),
  chunkId: z.string().min(1),
  documentTitle: z.string().min(1),
  pageNumber: z.number().int().positive().nullable(),
  quotedText: z.string().min(1),
  relevanceScore: z.number().min(0).max(1).optional(),
});

export type DocumentMetadataInput = z.infer<typeof documentMetadataSchema>;
export type DocumentsListQueryInput = z.infer<typeof documentsListQuerySchema>;
export type UploadDocumentBodyInput = z.infer<typeof uploadDocumentBodySchema>;
export type CitationReferenceInput = z.infer<typeof citationReferenceSchema>;
