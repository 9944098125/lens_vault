import { describe, expect, it } from 'vitest';
import {
  APP_NAME,
  DEFAULT_EMBEDDING_DIMENSIONS,
  DocumentFileType,
  DocumentStatus,
  ErrorCode,
  SharedAppError,
  citationReferenceSchema,
  documentMetadataSchema,
  loginRequestSchema,
  paginationQuerySchema,
  signupRequestSchema,
} from '../src/index.js';

describe('@lensvault/shared', () => {
  it('exports application constants and enums', () => {
    expect(APP_NAME).toBe('LensVault');
    expect(DEFAULT_EMBEDDING_DIMENSIONS).toBe(1536);
    expect(DocumentStatus.READY).toBe('ready');
    expect(DocumentStatus.UPLOADING).toBe('uploading');
    expect(DocumentFileType.PDF).toBe('pdf');
  });

  it('validates pagination query defaults and bounds', () => {
    const defaults = paginationQuerySchema.parse({});
    expect(defaults).toEqual({ page: 1, limit: 20 });

    const invalid = paginationQuerySchema.safeParse({ page: 0, limit: 500 });
    expect(invalid.success).toBe(false);
  });

  it('validates document metadata and citation schemas', () => {
    const validMeta = documentMetadataSchema.safeParse({
      title: 'Quarterly Financial Report',
      originalFileName: 'q4-report.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 2048,
      status: DocumentStatus.UPLOADING,
    });
    expect(validMeta.success).toBe(true);

    const validCitation = citationReferenceSchema.safeParse({
      documentId: '65f1a2b3c4d5e6f7a8b9c0d1',
      documentVersionId: '65f1a2b3c4d5e6f7a8b9c0d2',
      chunkId: '65f1a2b3c4d5e6f7a8b9c0d3',
      documentTitle: 'Quarterly Financial Report',
      pageNumber: 3,
      quotedText: 'Revenue increased by 14% year over year.',
      relevanceScore: 0.92,
    });
    expect(validCitation.success).toBe(true);
  });

  it('serializes SharedAppError cleanly', () => {
    const error = new SharedAppError({
      message: 'Validation failed',
      code: ErrorCode.VALIDATION_ERROR,
      statusCode: 400,
      details: [{ field: 'title', message: 'Required' }],
    });

    expect(error.toJSON('req-123')).toEqual({
      code: ErrorCode.VALIDATION_ERROR,
      message: 'Validation failed',
      details: [{ field: 'title', message: 'Required' }],
      requestId: 'req-123',
    });
  });

  it('validates signup and login request schemas and normalizes email', () => {
    const validSignup = signupRequestSchema.parse({
      name: '  John Doe ',
      email: ' JOHN@Example.com ',
      password: 'SecurePassword123!',
    });
    expect(validSignup).toEqual({
      name: 'John Doe',
      email: 'john@example.com',
      password: 'SecurePassword123!',
    });

    const weakPassword = signupRequestSchema.safeParse({
      name: 'John Doe',
      email: 'john@example.com',
      password: 'weak',
    });
    expect(weakPassword.success).toBe(false);

    const validLogin = loginRequestSchema.safeParse({
      email: 'john@example.com',
      password: 'SecurePassword123!',
    });
    expect(validLogin.success).toBe(true);
  });
});
