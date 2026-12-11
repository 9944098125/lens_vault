import {
  ChunkType,
  DocumentStatus,
  ExtractionMethod,
  VersionProcessingStatus,
} from '@lensvault/shared';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ConflictError } from '../src/common/errors/app-error.js';
import {
  createLocalStorageProvider,
  type StorageProvider,
} from '../src/integrations/storage/index.js';
import { DocumentChunkingJobRunner } from '../src/jobs/document-chunking.job.js';
import { DocumentExtractionJobRunner } from '../src/jobs/document-extraction.job.js';
import { DocumentChunkModel } from '../src/modules/document-chunks/document-chunk.model.js';
import { DocumentChunkRepository } from '../src/modules/document-chunks/document-chunk.repository.js';
import { DocumentVersionModel } from '../src/modules/document-versions/document-version.model.js';
import { DocumentModel } from '../src/modules/documents/document.model.js';
import { DocumentService } from '../src/modules/documents/document.service.js';
import {
  chunkExtractedDocument,
  chunkTableRows,
  ChunkingError,
  defaultTokenEstimator,
  DocumentChunkingService,
  estimateTokenCount,
} from '../src/modules/documents/chunking/index.js';
import { DocumentExtractionService } from '../src/modules/documents/extraction/index.js';
import type { ExtractionResult } from '../src/modules/documents/extraction/extraction-types.js';
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from './db-helper.js';

const CLIENT_ORIGIN = 'http://localhost:3000';
const PDF_MIME = 'application/pdf';

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildSimplePdf(text: string): Buffer {
  const ops = `BT /F1 12 Tf 72 720 Td (${escapePdfLiteral(text)}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objs.length; i += 1) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i += 1) {
    pdf += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

function extractCookies(setCookieHeaders: string[] | string | undefined) {
  const headers = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const cookieMap: Record<string, string> = {};
  for (const raw of headers) {
    const [pair] = raw.split(';');
    if (!pair) continue;
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    cookieMap[pair.slice(0, eqIndex).trim()] = pair.slice(eqIndex + 1).trim();
  }
  return {
    cookieHeader: Object.entries(cookieMap)
      .map(([k, v]) => `${k}=${v}`)
      .join('; '),
    csrfToken: cookieMap.lv_csrf_token ?? '',
  };
}

async function signupSession(app: ReturnType<typeof createApp>, name: string, email: string) {
  const res = await request(app)
    .post('/api/v1/auth/signup')
    .send({ name, email, password: 'SecurePassword123!' });
  expect(res.status).toBe(201);
  const { cookieHeader, csrfToken } = extractCookies(res.headers['set-cookie']);
  return { userId: res.body.data.user.id as string, cookieHeader, csrfToken };
}

describe('Document Chunking, Metadata Traceability & Persistence', () => {
  let sandboxRootDir: string;
  let storageDir: string;
  let tempDir: string;
  let storageProvider: StorageProvider;

  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    sandboxRootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lensvault-chunk-test-'));
    storageDir = path.join(sandboxRootDir, 'storage');
    tempDir = path.join(sandboxRootDir, 'tmp');
    storageProvider = createLocalStorageProvider(storageDir);
  });

  afterEach(async () => {
    if (sandboxRootDir) {
      await fs.rm(sandboxRootDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  describe('Pure Chunking Algorithm & Tokenization', () => {
    it('keeps a short PDF as one deterministic chunk and preserves page number', () => {
      const extraction: ExtractionResult = {
        documentId: 'doc-1',
        versionId: 'ver-1',
        fileType: 'pdf',
        extractedText: 'Quarterly results grew 14.5% year over year.',
        pages: [{ pageNumber: 1, text: 'Quarterly results grew 14.5% year over year.' }],
        metadata: { pageCount: 1, wordCount: 7, characterCount: 44, extractedAt: new Date() },
        warnings: [],
      };

      const run1 = chunkExtractedDocument({
        extraction,
        documentId: 'doc-1',
        documentVersionId: 'ver-1',
        ownerId: 'user-1',
      });
      const run2 = chunkExtractedDocument({
        extraction,
        documentId: 'doc-1',
        documentVersionId: 'ver-1',
        ownerId: 'user-1',
      });

      expect(run1.totalChunks).toBe(1);
      expect(run1.chunks[0]).toMatchObject({
        chunkIndex: 0,
        content: 'Quarterly results grew 14.5% year over year.',
        metadata: {
          sourceType: 'pdf',
          pageStart: 1,
          pageEnd: 1,
          containsTable: false,
        },
      });
      expect(run1.chunks[0]?.contentHash).toBe(run2.chunks[0]?.contentHash);
    });

    it('splits long multi-page PDF into bounded overlapping chunks with multi-page ranges and splits oversized paragraphs cleanly', () => {
      const sentenceA =
        'Authentication cookies remain strictly HTTP-only across all browser sessions at $0.00 cost. ';
      const sentenceB =
        'Encryption guarantees privacy even when untrusted content mentions 99.9% uptime. ';
      const longParaPage1 = sentenceA.repeat(4).trim();
      const longParaPage2 = sentenceB.repeat(2).trim();
      const oversizedParagraph =
        'Oversized sentence number one protects user isolation thoroughly. '.repeat(10).trim();

      const extraction: ExtractionResult = {
        documentId: 'doc-long',
        versionId: 'ver-long',
        fileType: 'pdf',
        extractedText: `${longParaPage1}\n\n${longParaPage2}\n\n${oversizedParagraph}`,
        pages: [
          { pageNumber: 1, text: longParaPage1 },
          { pageNumber: 2, text: `${longParaPage2}\n\n${oversizedParagraph}` },
        ],
        metadata: { pageCount: 2, wordCount: 160, characterCount: 1100, extractedAt: new Date() },
        warnings: [],
      };

      const result = chunkExtractedDocument({
        extraction,
        documentId: 'doc-long',
        documentVersionId: 'ver-long',
        ownerId: 'user-1',
        config: { targetTokens: 60, maxTokens: 90, overlapTokens: 30 },
      });

      expect(result.totalChunks).toBeGreaterThan(2);
      for (const chunk of result.chunks) {
        expect(chunk.tokenCount).toBeLessThanOrEqual(90);
        expect(chunk.tokenCount).toBeGreaterThan(0);
        expect(chunk.metadata.pageStart).toBeGreaterThanOrEqual(1);
        expect(chunk.metadata.pageEnd).toBeGreaterThanOrEqual(chunk.metadata.pageStart ?? 1);
      }

      // Overlap across page boundary: a chunk starting on page 1 and ending on page 2 carries
      // sentenceA overlap while incorporating page 2 content.
      const crossPageChunk = result.chunks.find(
        (c) => c.metadata.pageStart === 1 && c.metadata.pageEnd === 2,
      );
      expect(crossPageChunk).toBeDefined();
      expect(crossPageChunk?.content).toContain('HTTP-only');
      expect(crossPageChunk?.content).toContain('uptime');
    });

    it('preserves DOCX heading hierarchy without fabricating page numbers and rejects whitespace/punctuation-only content', () => {
      const extraction: ExtractionResult = {
        documentId: 'doc-docx',
        versionId: 'ver-docx',
        fileType: 'docx',
        extractedText: 'Security\nEncryption\nAll payloads are encrypted at rest.',
        blocks: [
          { type: 'paragraph', text: 'Security', headingLevel: 1 },
          { type: 'paragraph', text: 'Encryption', headingLevel: 2 },
          { type: 'paragraph', text: 'All payloads are encrypted at rest.' },
        ],
        metadata: { wordCount: 9, characterCount: 55, extractedAt: new Date() },
        warnings: [],
      };

      const result = chunkExtractedDocument({
        extraction,
        documentId: 'doc-docx',
        documentVersionId: 'ver-docx',
        ownerId: 'user-1',
      });

      expect(result.totalChunks).toBe(1);
      expect(result.chunks[0]?.metadata.sourceType).toBe('docx');
      expect(result.chunks[0]?.metadata.headingPath).toEqual(['Security', 'Encryption']);
      expect(result.chunks[0]?.metadata.sectionTitle).toBe('Encryption');
      expect(result.chunks[0]?.metadata.pageStart).toBeUndefined();
      expect(result.chunks[0]?.metadata.pageEnd).toBeUndefined();

      expect(() =>
        chunkExtractedDocument({
          extraction: {
            documentId: 'doc-empty',
            fileType: 'docx',
            extractedText: '   ... --- !!! ',
            blocks: [{ type: 'paragraph', text: '   ... --- !!! ' }],
            metadata: { wordCount: 0, characterCount: 15, extractedAt: new Date() },
            warnings: [],
          },
          documentId: 'doc-empty',
          documentVersionId: 'ver-empty',
          ownerId: 'user-1',
        }),
      ).toThrow(ChunkingError);

      expect(() =>
        chunkExtractedDocument({
          extraction,
          documentId: 'doc-docx',
          documentVersionId: 'ver-docx',
          ownerId: 'user-1',
          config: { targetTokens: 200, maxTokens: 100, overlapTokens: 20 },
        }),
      ).toThrow('Invalid chunking configuration');
    });
  });

  describe('Table-Aware Chunking', () => {
    it('keeps small tables together and splits large tables by rows while repeating headers', () => {
      const smallTable = chunkTableRows({
        rows: [
          ['Quarter', 'Revenue'],
          ['Q1', '$120,000'],
          ['Q2', '$135,000'],
        ],
        sourceType: 'docx',
        extractionMethod: ExtractionMethod.MAMMOTH,
        headingPath: ['Financials'],
        sectionTitle: 'Quarterly Revenue',
        config: { targetTokens: 800, maxTokens: 1000, overlapTokens: 120 },
        tokenEstimator: defaultTokenEstimator,
      });

      expect(smallTable).toHaveLength(1);
      expect(smallTable[0]?.content).toContain('Table: Quarterly Revenue');
      expect(smallTable[0]?.content).toContain('| Quarter | Revenue |');
      expect(smallTable[0]?.content).toContain('| Q1 | $120,000 |');
      expect(smallTable[0]?.content).toContain('| Q2 | $135,000 |');
      expect(smallTable[0]?.metadata.containsTable).toBe(true);

      const largeRows = [
        ['Account', 'Balance', 'Status'],
        ...Array.from({ length: 14 }, (_, idx) => [
          `Region_${idx + 1}`,
          `$${(idx + 1) * 1000}.50`,
          'Verified',
        ]),
      ];

      const splitTables = chunkTableRows({
        rows: largeRows,
        sourceType: 'docx',
        extractionMethod: ExtractionMethod.MAMMOTH,
        headingPath: ['Ledger', 'Balances'],
        sectionTitle: 'Account Balances',
        config: { targetTokens: 32, maxTokens: 42, overlapTokens: 8 },
        tokenEstimator: { countTokens: estimateTokenCount },
      });

      expect(splitTables.length).toBeGreaterThan(1);
      for (const tableChunk of splitTables) {
        expect(tableChunk.content).toContain('Table: Account Balances');
        expect(tableChunk.content).toContain('| Account | Balance | Status |');
        expect(tableChunk.metadata.containsTable).toBe(true);
        expect(tableChunk.metadata.chunkType).toBe(ChunkType.TABLE);
      }
      const joined = splitTables.map((c) => c.content).join('\n');
      expect(joined).toContain('Region_1');
      expect(joined).toContain('Region_14');
      expect(joined).toContain('$14000.50');
    });
  });

  describe('Persistence, Idempotency, Failures & Pipeline Integration', () => {
    it('enforces extraction prerequisite, persists owner-scoped chunks without embeddings, supports idempotent retries & rollback safety', async () => {
      const extractionService = new DocumentExtractionService({ storageProvider });
      const chunkingService = new DocumentChunkingService({
        extractionService,
        defaultConfig: { targetTokens: 50, maxTokens: 80, overlapTokens: 10 },
      });
      const documentService = new DocumentService({ storageProvider, autoExtractOnUpload: false });

      const app = createApp({
        v1: {
          documents: {
            service: documentService,
            tempDir,
            uploadRateLimit: 1000,
          },
        },
      });

      const owner = await signupSession(app, 'Chunk Owner', 'chunk-owner@lensvault.dev');
      const attacker = await signupSession(app, 'Attacker', 'chunk-attacker@lensvault.dev');

      const uploadRes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', owner.cookieHeader)
        .set('X-CSRF-Token', owner.csrfToken)
        .attach(
          'file',
          buildSimplePdf(
            'Section 1 Overview: LensVault isolates chunks strictly by owner and version.',
          ),
          { filename: 'overview.pdf', contentType: PDF_MIME },
        );
      expect(uploadRes.status).toBe(201);
      const docId = uploadRes.body.data.id as string;

      // 1. Chunking before extraction fails safely with EXTRACTION_NOT_READY
      await expect(
        chunkingService.chunkDocumentVersion({ ownerId: owner.userId, documentId: docId }),
      ).rejects.toMatchObject({ reason: 'EXTRACTION_NOT_READY' });

      // Run extraction first
      await extractionService.extractDocumentVersion({ ownerId: owner.userId, documentId: docId });

      // 2. Chunking succeeds and persists chunks cleanly without embeddings
      const chunkRes = await chunkingService.chunkDocumentVersion({
        ownerId: owner.userId,
        documentId: docId,
      });
      expect(chunkRes.totalChunks).toBe(1);

      const persistedChunks = await DocumentChunkModel.find({
        ownerId: owner.userId,
        documentId: docId,
      }).exec();
      expect(persistedChunks).toHaveLength(1);
      expect(persistedChunks[0]?.embedding).toBeUndefined();
      expect(persistedChunks[0]?.contentHash).toMatch(/^[a-f0-9]{64}$/);
      expect(persistedChunks[0]?.pageNumber).toBe(1);

      const docAfterChunk = await DocumentModel.findById(docId).exec();
      expect(docAfterChunk?.status).toBe(DocumentStatus.CHUNKED);
      expect(docAfterChunk?.totalChunks).toBe(1);

      // 3. Reprocessing with a failing DB persistence does NOT destroy existing valid chunks
      const failingChunkRepo = new DocumentChunkRepository();
      vi.spyOn(failingChunkRepo, 'replaceForVersionSafely').mockRejectedValueOnce(
        new Error('Disk IO write failed'),
      );
      const failingChunkService = new DocumentChunkingService({
        extractionService,
        chunkRepo: failingChunkRepo,
      });

      await expect(
        failingChunkService.chunkDocumentVersion({ ownerId: owner.userId, documentId: docId }),
      ).rejects.toMatchObject({ reason: 'PERSISTENCE_FAILED' });

      // Existing chunk remains intact!
      expect(await DocumentChunkModel.countDocuments({ documentId: docId })).toBe(1);
      expect((await DocumentModel.findById(docId).exec())?.status).toBe(
        DocumentStatus.CHUNKING_FAILED,
      );

      // 4. Retry recovers cleanly without duplicate chunks
      await chunkingService.chunkDocumentVersion({ ownerId: owner.userId, documentId: docId });
      expect(await DocumentChunkModel.countDocuments({ documentId: docId })).toBe(1);
      expect((await DocumentModel.findById(docId).exec())?.status).toBe(DocumentStatus.CHUNKED);

      // 5. Concurrent chunking rejected with ConflictError
      const ver = await DocumentVersionModel.findOne({ documentId: docId }).exec();
      await DocumentVersionModel.updateOne(
        { _id: ver?._id },
        { $set: { processingStatus: VersionProcessingStatus.CHUNKING } },
      );
      await expect(
        chunkingService.chunkDocumentVersion({ ownerId: owner.userId, documentId: docId }),
      ).rejects.toThrow(ConflictError);

      // Reset to EXTRACTED so background trigger test works cleanly
      await DocumentVersionModel.updateOne(
        { _id: ver?._id },
        { $set: { processingStatus: VersionProcessingStatus.EXTRACTED } },
      );

      // Cross-user trigger rejected with 404
      const crossChunkRes = await request(app)
        .post(`/api/v1/documents/${docId}/chunk`)
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', attacker.cookieHeader)
        .set('X-CSRF-Token', attacker.csrfToken);
      expect(crossChunkRes.status).toBe(404);
    });

    it('chains background extraction into background chunking and deletes chunks on document deletion', async () => {
      const extractionService = new DocumentExtractionService({ storageProvider });
      const chunkingService = new DocumentChunkingService({ extractionService });
      const chunkRunner = new DocumentChunkingJobRunner({ chunkingService, maxConcurrency: 2 });
      const extractRunner = new DocumentExtractionJobRunner({
        extractionService,
        maxConcurrency: 2,
        onExtractionSuccess: (payload) => {
          chunkRunner.enqueue(payload);
        },
      });
      const documentService = new DocumentService({
        storageProvider,
        extractionJobRunner: extractRunner,
        chunkingJobRunner: chunkRunner,
        autoExtractOnUpload: true,
      });

      const app = createApp({
        v1: {
          documents: {
            service: documentService,
            tempDir,
            uploadRateLimit: 1000,
          },
        },
      });

      const owner = await signupSession(app, 'Pipeline User', 'pipeline-chunk@lensvault.dev');

      const uploadRes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', owner.cookieHeader)
        .set('X-CSRF-Token', owner.csrfToken)
        .attach(
          'file',
          buildSimplePdf('Automated chained pipeline verified from upload to chunks.'),
          { filename: 'chained.pdf', contentType: PDF_MIME },
        );
      expect(uploadRes.status).toBe(201);
      const docId = uploadRes.body.data.id as string;

      await extractRunner.drain();
      await chunkRunner.drain();

      const detailRes = await request(app)
        .get(`/api/v1/documents/${docId}`)
        .set('Cookie', owner.cookieHeader);

      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.document.status).toBe(DocumentStatus.CHUNKED);
      expect(detailRes.body.data.document.totalChunks).toBe(1);
      expect(await DocumentChunkModel.countDocuments({ documentId: docId })).toBe(1);

      // Deleting document removes chunks, versions, metadata, and storage artifacts
      const delRes = await request(app)
        .delete(`/api/v1/documents/${docId}`)
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', owner.cookieHeader)
        .set('X-CSRF-Token', owner.csrfToken);

      expect(delRes.status).toBe(200);
      expect(await DocumentChunkModel.countDocuments({ documentId: docId })).toBe(0);
    });
  });
});
