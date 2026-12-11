import {
  ChunkType,
  DocumentStatus,
  ExtractionMethod,
  ProcessingStageStatus,
  VersionProcessingStatus,
} from '@lensvault/shared';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { APIConnectionTimeoutError, AuthenticationError, RateLimitError } from 'openai';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import {
  OpenAIEmbeddingProvider,
  type OpenAIEmbeddingsClient,
} from '../src/integrations/ai/openai-embedding.provider.js';
import { LocalStorageProvider } from '../src/integrations/storage/local-storage.provider.js';
import { DocumentChunkingJobRunner } from '../src/jobs/document-chunking.job.js';
import { DocumentEmbeddingJobRunner } from '../src/jobs/document-embedding.job.js';
import { DocumentExtractionJobRunner } from '../src/jobs/document-extraction.job.js';
import { DocumentChunkModel } from '../src/modules/document-chunks/document-chunk.model.js';
import { documentChunkRepository } from '../src/modules/document-chunks/document-chunk.repository.js';
import { DocumentVersionModel } from '../src/modules/document-versions/document-version.model.js';
import { documentVersionRepository } from '../src/modules/document-versions/document-version.repository.js';
import { DocumentModel } from '../src/modules/documents/document.model.js';
import { DocumentService } from '../src/modules/documents/document.service.js';
import { DocumentChunkingService } from '../src/modules/documents/chunking/chunking-service.js';
import { DocumentExtractionService } from '../src/modules/documents/extraction/extraction-service.js';
import {
  DocumentEmbeddingService,
  EmbeddingError,
  type EmbeddingProvider,
  executeWithEmbeddingRetry,
  validateEmbeddingBatchResponse,
  validateEmbeddingVector,
} from '../src/modules/embeddings/index.js';
import { ConflictError, NotFoundError } from '../src/common/errors/app-error.js';
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from './db-helper.js';

const CLIENT_ORIGIN = env.CLIENT_URL;
const PDF_MIME = 'application/pdf';
const TEST_DIMENSIONS = env.EMBEDDING_DIMENSIONS;

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function deterministicVector(seedText: string, dimensions = TEST_DIMENSIONS): number[] {
  const hash = crypto.createHash('sha256').update(seedText, 'utf8').digest();
  const vector: number[] = new Array<number>(dimensions);
  for (let i = 0; i < dimensions; i += 1) {
    const byte = hash[i % hash.length] ?? 1;
    vector[i] = Number((((byte + i) % 100) / 100).toFixed(4));
  }
  return vector;
}

function buildSimplePdf(text: string): Buffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const contentStream = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(contentStream, 'utf8')} >>\nstream\n${contentStream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function extractCookies(setCookieHeader: string[] | string | undefined): Record<string, string> {
  const cookieList = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const jar: Record<string, string> = {};
  for (const entry of cookieList) {
    const [pair] = entry.split(';');
    if (!pair) continue;
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    jar[pair.slice(0, eqIndex).trim()] = pair.slice(eqIndex + 1).trim();
  }
  return jar;
}

function toCookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function signupSession(app: Express, name: string, email: string) {
  const res = await request(app)
    .post('/api/v1/auth/signup')
    .set('Origin', CLIENT_ORIGIN)
    .send({ name, email, password: 'ValidPassword123!' });

  expect(res.status).toBe(201);
  const cookies = extractCookies(res.headers['set-cookie']);
  return {
    userId: res.body.data.user.id as string,
    cookieHeader: toCookieHeader(cookies),
    csrfToken: cookies.lv_csrf_token ?? '',
  };
}

class MockEmbeddingProvider implements EmbeddingProvider {
  public readonly model: string;
  public readonly dimensions: number;
  public readonly calls: string[][] = [];
  private handler?: (texts: string[], callIndex: number) => Promise<number[][]> | number[][];

  constructor(options?: {
    model?: string;
    dimensions?: number;
    handler?: (texts: string[], callIndex: number) => Promise<number[][]> | number[][];
  }) {
    this.model = options?.model ?? 'text-embedding-3-small';
    this.dimensions = options?.dimensions ?? TEST_DIMENSIONS;
    this.handler = options?.handler;
  }

  public async embedDocuments(texts: string[]): Promise<number[][]> {
    const callIndex = this.calls.length;
    this.calls.push([...texts]);
    if (this.handler) {
      return this.handler(texts, callIndex);
    }
    return texts.map((text) => deterministicVector(`${this.model}:${text}`, this.dimensions));
  }

  public async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.embedDocuments([text]);
    if (!vector) {
      throw new Error('Missing vector');
    }
    return vector;
  }
}

describe('Embedding Generation, Validation, Batching & Atlas Index Preparation', () => {
  let rootStorageDir: string;
  let tempDir: string;
  let storageProvider: LocalStorageProvider;

  beforeAll(async () => {
    await setupTestDatabase();
    rootStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lensvault-embed-test-'));
    tempDir = path.join(rootStorageDir, 'tmp');
    storageProvider = new LocalStorageProvider(rootStorageDir);
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
    await fs.rm(rootStorageDir, { recursive: true, force: true });
  });

  describe('Embedding Validation & OpenAI Provider Adapter', () => {
    it('validates dimensions, finite numeric elements, and rejects malformed or mismatched vectors', () => {
      const valid = deterministicVector('ok');
      expect(validateEmbeddingVector(valid, TEST_DIMENSIONS)).toEqual(valid);

      expect(() => validateEmbeddingVector([], TEST_DIMENSIONS)).toThrow(EmbeddingError);
      expect(() => validateEmbeddingVector([0.1, 0.2], TEST_DIMENSIONS)).toThrow(
        expect.objectContaining({ reason: 'DIMENSION_MISMATCH' }),
      );

      const withNaN = [...valid];
      withNaN[5] = Number.NaN;
      expect(() => validateEmbeddingVector(withNaN, TEST_DIMENSIONS)).toThrow(
        expect.objectContaining({ reason: 'NON_FINITE_VECTOR' }),
      );

      const withInfinity = [...valid];
      withInfinity[7] = Number.POSITIVE_INFINITY;
      expect(() => validateEmbeddingVector(withInfinity, TEST_DIMENSIONS)).toThrow(
        expect.objectContaining({ reason: 'NON_FINITE_VECTOR' }),
      );

      const withString = [...valid] as unknown[];
      withString[2] = '0.5';
      expect(() => validateEmbeddingVector(withString, TEST_DIMENSIONS)).toThrow(
        expect.objectContaining({ reason: 'NON_FINITE_VECTOR' }),
      );

      expect(() => validateEmbeddingBatchResponse([valid], 2, TEST_DIMENSIONS)).toThrow(
        expect.objectContaining({ reason: 'INVALID_EMBEDDING_RESPONSE' }),
      );
    });

    it('sorts OpenAI embeddings response items by index and validates query/document inputs', async () => {
      const vec0 = deterministicVector('first');
      const vec1 = deterministicVector('second');

      const mockClient: OpenAIEmbeddingsClient = {
        embeddings: {
          create: async () => ({
            object: 'list',
            model: 'text-embedding-3-small',
            data: [
              { object: 'embedding', index: 1, embedding: vec1 },
              { object: 'embedding', index: 0, embedding: vec0 },
            ],
            usage: { prompt_tokens: 10, total_tokens: 10 },
          }),
        },
      };

      const provider = new OpenAIEmbeddingProvider({
        apiKey: 'test-key-never-called',
        model: 'text-embedding-3-small',
        dimensions: TEST_DIMENSIONS,
        client: mockClient,
      });

      const docsResult = await provider.embedDocuments(['first', 'second']);
      expect(docsResult).toEqual([vec0, vec1]);

      const singleClient: OpenAIEmbeddingsClient = {
        embeddings: {
          create: async () => ({
            data: [{ index: 0, embedding: vec0 }],
          }),
        },
      };
      const queryProvider = new OpenAIEmbeddingProvider({
        apiKey: 'test-key',
        model: 'text-embedding-3-small',
        dimensions: TEST_DIMENSIONS,
        client: singleClient,
      });
      await expect(queryProvider.embedQuery('hello')).resolves.toEqual(vec0);
      await expect(queryProvider.embedQuery('   ')).rejects.toMatchObject({
        reason: 'INVALID_EMBEDDING_INPUT',
      });
    });

    it('maps malformed responses, rate limits, timeouts, and auth failures accurately and respects retry rules', async () => {
      const makeProvider = (createImpl: () => Promise<unknown>) =>
        new OpenAIEmbeddingProvider({
          apiKey: 'test-key',
          model: 'text-embedding-3-small',
          dimensions: TEST_DIMENSIONS,
          client: { embeddings: { create: createImpl } },
        });

      await expect(
        makeProvider(async () => ({ invalid: true })).embedDocuments(['hello']),
      ).rejects.toMatchObject({ reason: 'INVALID_EMBEDDING_RESPONSE', isRetryable: false });

      await expect(
        makeProvider(async () => ({ data: [{ index: 0, embedding: [] }] })).embedDocuments([
          'hello',
        ]),
      ).rejects.toMatchObject({ reason: 'INVALID_EMBEDDING_RESPONSE', isRetryable: false });

      await expect(
        makeProvider(async () => {
          throw new AuthenticationError(
            401,
            { message: 'Invalid API key' },
            'Invalid key',
            new Headers(),
          );
        }).embedDocuments(['hello']),
      ).rejects.toMatchObject({ reason: 'PROVIDER_AUTH_ERROR', isRetryable: false });

      await expect(
        makeProvider(async () => {
          throw new RateLimitError(429, { message: 'Rate limited' }, 'Rate limited', new Headers());
        }).embedDocuments(['hello']),
      ).rejects.toMatchObject({ reason: 'PROVIDER_RATE_LIMIT', isRetryable: true });

      await expect(
        makeProvider(async () => {
          throw new APIConnectionTimeoutError({ message: 'Request timed out' });
        }).embedDocuments(['hello']),
      ).rejects.toMatchObject({ reason: 'PROVIDER_TIMEOUT', isRetryable: true });

      // Transient errors retry up to maxRetries; non-retryable auth fails immediately without retrying
      let rateLimitAttempts = 0;
      const recovered = await executeWithEmbeddingRetry(
        async () => {
          rateLimitAttempts += 1;
          if (rateLimitAttempts < 3) {
            throw new EmbeddingError({
              reason: 'PROVIDER_RATE_LIMIT',
              message: 'Temporary rate limit',
              isRetryable: true,
            });
          }
          return 'ok';
        },
        { maxRetries: 3, baseDelayMs: 10, sleep: async () => undefined },
      );
      expect(recovered).toBe('ok');
      expect(rateLimitAttempts).toBe(3);

      let authAttempts = 0;
      await expect(
        executeWithEmbeddingRetry(
          async () => {
            authAttempts += 1;
            throw new EmbeddingError({
              reason: 'PROVIDER_AUTH_ERROR',
              message: 'Invalid auth',
              isRetryable: false,
            });
          },
          { maxRetries: 3, baseDelayMs: 10, sleep: async () => undefined },
        ),
      ).rejects.toMatchObject({ reason: 'PROVIDER_AUTH_ERROR' });
      expect(authAttempts).toBe(1);
    });
  });

  describe('Batch Processing, Idempotency, Partial Failure Recovery & Security', () => {
    async function seedChunkedDocument(app: Express, chunkTexts: string[]) {
      const owner = await signupSession(app, 'Embed Owner', 'embed-owner@lensvault.dev');
      const attacker = await signupSession(app, 'Embed Attacker', 'embed-attacker@lensvault.dev');

      const uploadRes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', owner.cookieHeader)
        .set('X-CSRF-Token', owner.csrfToken)
        .attach('file', buildSimplePdf('Seed document text.'), {
          filename: 'seed.pdf',
          contentType: PDF_MIME,
        });
      expect(uploadRes.status).toBe(201);

      const docId = uploadRes.body.data.id as string;
      const version = await DocumentVersionModel.findOne({ documentId: docId }).exec();
      expect(version).not.toBeNull();
      const versionId = version!._id.toString();

      await documentVersionRepository.markExtractionSucceeded(versionId, owner.userId, {
        extractionStorageKey: `${owner.userId}/ext-dummy.json`,
        extractionVersion: 1,
        totalPages: 1,
        wordCount: 20,
        characterCount: 120,
        extractionWarnings: [],
      });

      await documentChunkRepository.replaceForVersionSafely(
        owner.userId,
        docId,
        versionId,
        chunkTexts.map((content, chunkIndex) => ({
          chunkIndex,
          content,
          contentHash: sha256(content),
          tokenCount: 12,
          pageNumber: 1,
          metadata: {
            sourceType: 'pdf',
            pageStart: 1,
            pageEnd: 1,
            headingPath: [],
            containsTable: false,
            chunkType: ChunkType.PARAGRAPH,
            extractionMethod: ExtractionMethod.PDFJS,
          },
        })),
      );

      await documentVersionRepository.markChunkingSucceeded(versionId, owner.userId, {
        totalChunks: chunkTexts.length,
      });
      await DocumentModel.updateOne(
        { _id: docId },
        { $set: { status: DocumentStatus.CHUNKED, totalChunks: chunkTexts.length } },
      ).exec();

      return { owner, attacker, docId, versionId };
    }

    it('processes chunks in batches, recovers from partial batch failure without duplicate calls, and re-embeds on content or model change', async () => {
      const app = createApp({
        v1: {
          documents: {
            service: new DocumentService({ storageProvider, autoExtractOnUpload: false }),
            tempDir,
            uploadRateLimit: 1000,
          },
        },
      });

      const chunks = ['Chunk alpha', 'Chunk beta', 'Chunk gamma', 'Chunk delta', 'Chunk epsilon'];
      const { owner, attacker, docId, versionId } = await seedChunkedDocument(app, chunks);

      // Simulate batch failure on 2nd batch (chunks 2..3) after 1st batch (chunks 0..1) persisted
      let shouldFailSecondBatch = true;
      const partialFailureProvider = new MockEmbeddingProvider({
        handler: async (texts) => {
          if (shouldFailSecondBatch && texts[0] === 'Chunk gamma') {
            throw new EmbeddingError({
              reason: 'PROVIDER_RATE_LIMIT',
              message: 'Embedding provider rate limit exceeded; retry scheduled later',
              statusCode: 429,
              isRetryable: false,
            });
          }
          return texts.map((t) => deterministicVector(`text-embedding-3-small:${t}`));
        },
      });

      const embeddingService = new DocumentEmbeddingService({
        provider: partialFailureProvider,
        batchSize: 2,
        maxRetries: 0,
      });

      await expect(
        embeddingService.embedDocumentVersion({ ownerId: owner.userId, documentId: docId }),
      ).rejects.toMatchObject({ reason: 'PROVIDER_RATE_LIMIT' });

      // Partial failure must NOT mark document or version indexed
      const docAfterPartial = await DocumentModel.findById(docId).exec();
      const verAfterPartial = await DocumentVersionModel.findById(versionId).exec();
      expect(docAfterPartial?.status).toBe(DocumentStatus.EMBEDDING_FAILED);
      expect(verAfterPartial?.processingStatus).toBe(VersionProcessingStatus.EMBEDDING_FAILED);
      expect(verAfterPartial?.embeddingStatus).toBe(ProcessingStageStatus.FAILED);

      // Verify batch 0 (chunks 0 & 1) survived cleanly while chunks 2..4 remain unembedded
      const storedAfterPartial = await DocumentChunkModel.find({ documentVersionId: versionId })
        .sort({ chunkIndex: 1 })
        .exec();
      expect(storedAfterPartial[0]?.embedding).toHaveLength(TEST_DIMENSIONS);
      expect(storedAfterPartial[1]?.embedding).toHaveLength(TEST_DIMENSIONS);
      expect(storedAfterPartial[2]?.embedding).toBeUndefined();

      // Retry: should ONLY request embeddings for missing chunks [2, 3, 4], skipping [0, 1]!
      shouldFailSecondBatch = false;
      partialFailureProvider.calls.length = 0;

      const retrySummary = await embeddingService.embedDocumentVersion({
        ownerId: owner.userId,
        documentId: docId,
      });
      expect(retrySummary.totalChunks).toBe(5);
      expect(retrySummary.skippedChunks).toBe(2);
      expect(retrySummary.embeddedChunks).toBe(3);
      expect(partialFailureProvider.calls).toEqual([
        ['Chunk gamma', 'Chunk delta'],
        ['Chunk epsilon'],
      ]);

      const docAfterSuccess = await DocumentModel.findById(docId).exec();
      const verAfterSuccess = await DocumentVersionModel.findById(versionId).exec();
      expect(docAfterSuccess?.status).toBe(DocumentStatus.INDEXED);
      expect(verAfterSuccess?.processingStatus).toBe(VersionProcessingStatus.INDEXED);
      expect(verAfterSuccess?.embeddingStatus).toBe(ProcessingStageStatus.COMPLETED);
      expect(verAfterSuccess?.embeddingModel).toBe('text-embedding-3-small');
      expect(verAfterSuccess?.embeddingDimensions).toBe(TEST_DIMENSIONS);

      // Idempotent re-run: 0 provider calls!
      partialFailureProvider.calls.length = 0;
      const idempotentSummary = await embeddingService.embedDocumentVersion({
        ownerId: owner.userId,
        documentId: docId,
      });
      expect(idempotentSummary.skippedChunks).toBe(5);
      expect(idempotentSummary.embeddedChunks).toBe(0);
      expect(partialFailureProvider.calls).toEqual([]);

      // Content change on chunk 2 triggers regeneration ONLY for chunk 2
      const updatedContent = 'Chunk gamma updated securely';
      await DocumentChunkModel.updateOne(
        { documentVersionId: versionId, chunkIndex: 2 },
        { $set: { content: updatedContent, contentHash: sha256(updatedContent) } },
      ).exec();
      const contentRetry = await embeddingService.embedDocumentVersion({
        ownerId: owner.userId,
        documentId: docId,
      });
      expect(contentRetry.skippedChunks).toBe(4);
      expect(contentRetry.embeddedChunks).toBe(1);
      expect(partialFailureProvider.calls).toEqual([[updatedContent]]);

      // Model change triggers full re-embedding for all 5 chunks
      const upgradedProvider = new MockEmbeddingProvider({ model: 'text-embedding-3-large-1536' });
      const upgradedService = new DocumentEmbeddingService({
        provider: upgradedProvider,
        batchSize: 2,
      });
      const modelRetry = await upgradedService.embedDocumentVersion({
        ownerId: owner.userId,
        documentId: docId,
      });
      expect(modelRetry.skippedChunks).toBe(0);
      expect(modelRetry.embeddedChunks).toBe(5);
      expect(modelRetry.model).toBe('text-embedding-3-large-1536');

      // Security: list & detail HTTP responses never expose vectors or chunk text
      const listRes = await request(app).get('/api/v1/documents').set('Cookie', owner.cookieHeader);
      expect(listRes.status).toBe(200);
      expect(JSON.stringify(listRes.body)).not.toContain('Chunk alpha');
      expect(JSON.stringify(listRes.body)).not.toContain('embedding');

      const detailRes = await request(app)
        .get(`/api/v1/documents/${docId}`)
        .set('Cookie', owner.cookieHeader);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.document.status).toBe(DocumentStatus.INDEXED);
      expect(detailRes.body.data.versions[0].embeddingModel).toBe('text-embedding-3-large-1536');
      expect(JSON.stringify(detailRes.body)).not.toContain('Chunk alpha');

      // Security: cross-user trigger rejected with 404
      const crossEmbedRes = await request(app)
        .post(`/api/v1/documents/${docId}/embed`)
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', attacker.cookieHeader)
        .set('X-CSRF-Token', attacker.csrfToken);
      expect(crossEmbedRes.status).toBe(404);
    });

    it('rejects premature/concurrent embedding, enforces bounded runner concurrency, and completes full chained upload pipeline cleanly', async () => {
      let inFlightProviderCalls = 0;
      let maxConcurrentCalls = 0;

      const provider = new MockEmbeddingProvider({
        handler: async (texts) => {
          inFlightProviderCalls += 1;
          maxConcurrentCalls = Math.max(maxConcurrentCalls, inFlightProviderCalls);
          await new Promise((resolve) => setTimeout(resolve, 15));
          inFlightProviderCalls -= 1;
          return texts.map((t) => deterministicVector(`chain:${t}`));
        },
      });

      const extractionService = new DocumentExtractionService({ storageProvider });
      const chunkingService = new DocumentChunkingService({ extractionService });
      const embeddingService = new DocumentEmbeddingService({ provider, batchSize: 4 });

      const embedRunner = new DocumentEmbeddingJobRunner({ embeddingService, maxConcurrency: 1 });
      const chunkRunner = new DocumentChunkingJobRunner({
        chunkingService,
        maxConcurrency: 2,
        onChunkingSuccess: (payload) => {
          embedRunner.enqueue(payload);
        },
      });
      const extractRunner = new DocumentExtractionJobRunner({
        extractionService,
        maxConcurrency: 2,
        onExtractionSuccess: (payload) => {
          chunkRunner.enqueue(payload);
        },
      });

      const app = createApp({
        v1: {
          documents: {
            service: new DocumentService({
              storageProvider,
              extractionJobRunner: extractRunner,
              chunkingJobRunner: chunkRunner,
              embeddingJobRunner: embedRunner,
              autoExtractOnUpload: true,
            }),
            tempDir,
            uploadRateLimit: 1000,
          },
        },
      });

      const owner = await signupSession(app, 'Full Chain User', 'full-chain@lensvault.dev');
      const otherDocOwner = await signupSession(app, 'Other User', 'other-chain@lensvault.dev');

      const upload1 = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', owner.cookieHeader)
        .set('X-CSRF-Token', owner.csrfToken)
        .attach(
          'file',
          buildSimplePdf('First full pipeline PDF indexed cleanly with embeddings.'),
          { filename: 'chain-one.pdf', contentType: PDF_MIME },
        );
      expect(upload1.status).toBe(201);
      const doc1Id = upload1.body.data.id as string;

      const upload2 = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', owner.cookieHeader)
        .set('X-CSRF-Token', owner.csrfToken)
        .attach('file', buildSimplePdf('Second full pipeline PDF verifies bounded concurrency.'), {
          filename: 'chain-two.pdf',
          contentType: PDF_MIME,
        });
      expect(upload2.status).toBe(201);

      await extractRunner.drain();
      await chunkRunner.drain();
      await embedRunner.drain();

      expect(maxConcurrentCalls).toBe(1);

      const finalDetail = await request(app)
        .get(`/api/v1/documents/${doc1Id}`)
        .set('Cookie', owner.cookieHeader);
      expect(finalDetail.status).toBe(200);
      expect(finalDetail.body.data.document.status).toBe(DocumentStatus.INDEXED);
      expect(finalDetail.body.data.document.totalChunks).toBe(1);

      // Verify invalid versionId relationship throws NotFoundError
      await expect(
        embeddingService.embedDocumentVersion({
          ownerId: owner.userId,
          documentId: upload2.body.data.id as string,
          versionId: finalDetail.body.data.document.currentVersionId as string,
        }),
      ).rejects.toThrow(NotFoundError);

      // Verify concurrent EMBEDDING status triggers ConflictError
      await DocumentVersionModel.updateOne(
        { _id: finalDetail.body.data.document.currentVersionId },
        { $set: { processingStatus: VersionProcessingStatus.EMBEDDING } },
      ).exec();
      await expect(
        embeddingService.embedDocumentVersion({ ownerId: owner.userId, documentId: doc1Id }),
      ).rejects.toThrow(ConflictError);

      // Un-chunked document cannot be embedded directly
      const manualDocService = new DocumentService({ storageProvider, autoExtractOnUpload: false });
      const rawApp = createApp({
        v1: {
          documents: { service: manualDocService, tempDir, uploadRateLimit: 1000 },
        },
      });
      const unchunkedUpload = await request(rawApp)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', otherDocOwner.cookieHeader)
        .set('X-CSRF-Token', otherDocOwner.csrfToken)
        .attach('file', buildSimplePdf('Unchunked file'), {
          filename: 'unchunked.pdf',
          contentType: PDF_MIME,
        });
      await expect(
        embeddingService.embedDocumentVersion({
          ownerId: otherDocOwner.userId,
          documentId: unchunkedUpload.body.data.id as string,
        }),
      ).rejects.toMatchObject({ reason: 'CHUNKING_NOT_READY' });
    });
  });
});
