import { DocumentStatus, ErrorCode, VersionProcessingStatus } from '@lensvault/shared';
import mongoose from 'mongoose';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { InternalServerError } from '../src/common/errors/app-error.js';
import {
  createLocalStorageProvider,
  type StorageProvider,
} from '../src/integrations/storage/index.js';
import { DocumentVersionModel } from '../src/modules/document-versions/document-version.model.js';
import { DocumentVersionRepository } from '../src/modules/document-versions/document-version.repository.js';
import { DocumentModel } from '../src/modules/documents/document.model.js';
import { DocumentRepository } from '../src/modules/documents/document.repository.js';
import { DocumentService } from '../src/modules/documents/document.service.js';
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from './db-helper.js';

const CLIENT_ORIGIN = 'http://localhost:3000';
const PDF_MIME = 'application/pdf';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function createValidPdfBuffer(body = 'LensVault sample PDF content'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Content (${body}) >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
    'utf8',
  );
}

/**
 * Builds a minimal uncompressed (stored, method=0) valid ZIP archive in memory
 * so tests can craft real OOXML DOCX packages, XLSX archives, or generic ZIPs without external deps.
 */
function buildZipArchive(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, 'utf8');
    const data = entry.content;

    const localHeader = Buffer.alloc(30 + nameBuffer.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(0, 8); // compression method: stored
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(0, 14); // crc32 (not checked by parser)
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuffer.copy(localHeader, 30);

    localParts.push(localHeader, data);

    const centralHeader = Buffer.alloc(46 + nameBuffer.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10); // compression method: stored
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuffer.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}

function createValidDocxBuffer(): Buffer {
  return buildZipArchive([
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        'utf8',
      ),
    },
    {
      name: 'word/document.xml',
      content: Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello LensVault</w:t></w:r></w:p></w:body></w:document>',
        'utf8',
      ),
    },
  ]);
}

function extractCookies(setCookieHeaders: string[] | string | undefined): {
  cookieHeader: string;
  csrfToken: string;
} {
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

async function createAuthenticatedSession(
  app: ReturnType<typeof createApp>,
  params: { name: string; email: string; password?: string },
) {
  const res = await request(app)
    .post('/api/v1/auth/signup')
    .send({
      name: params.name,
      email: params.email,
      password: params.password ?? 'SecurePassword123!',
    });
  expect(res.status).toBe(201);
  const { cookieHeader, csrfToken } = extractCookies(res.headers['set-cookie']);
  return {
    userId: res.body.data.user.id as string,
    cookieHeader,
    csrfToken,
  };
}

describe('Document Upload, Private Storage & Ownership Authorization', () => {
  let sandboxRootDir: string;
  let storageDir: string;
  let tempDir: string;
  let storageProvider: StorageProvider;

  function buildIsolatedApp(maxFileSizeBytes = 1024 * 512, customStorage = storageProvider) {
    const service = new DocumentService({
      storageProvider: customStorage,
      maxFileSizeBytes,
    });
    return createApp({
      v1: {
        documents: {
          service,
          tempDir,
          maxFileSizeBytes,
          uploadRateLimit: 1000,
        },
      },
    });
  }

  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    sandboxRootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lensvault-doc-test-'));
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

  describe('Upload Validation & Format Verification', () => {
    it('uploads a valid PDF privately, stores SHA-256 checksum, hides storageKey, and cleans up temp files', async () => {
      const app = buildIsolatedApp();
      const user = await createAuthenticatedSession(app, {
        name: 'Alice',
        email: 'alice-pdf@lensvault.dev',
      });

      const pdfBuffer = createValidPdfBuffer();
      const res = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', user.cookieHeader)
        .set('X-CSRF-Token', user.csrfToken)
        .field('title', 'Architecture Brief')
        .attach('file', pdfBuffer, { filename: 'architecture.pdf', contentType: PDF_MIME });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        ownerId: user.userId,
        title: 'Architecture Brief',
        originalFileName: 'architecture.pdf',
        mimeType: PDF_MIME,
        fileExtension: '.pdf',
        fileSize: pdfBuffer.length,
        status: DocumentStatus.UPLOADED,
      });
      expect(res.body.data.storageKey).toBeUndefined();
      expect(res.body.data.currentVersionId).toBeTruthy();

      const dbDoc = await DocumentModel.findById(res.body.data.id).exec();
      expect(dbDoc).not.toBeNull();
      expect(dbDoc?.storageKey).toMatch(new RegExp(`^${user.userId}/[a-f0-9-]+\\.pdf$`));
      expect(dbDoc?.checksum).toMatch(/^[a-f0-9]{64}$/);
      if (dbDoc) {
        expect(await storageProvider.exists(dbDoc.storageKey)).toBe(true);
      }

      const dbVersion = await DocumentVersionModel.findOne({ documentId: dbDoc?._id }).exec();
      expect(dbVersion?.versionNumber).toBe(1);
      expect(dbVersion?.processingStatus).toBe(VersionProcessingStatus.PENDING);

      const remainingTemp = await fs.readdir(tempDir).catch(() => []);
      expect(remainingTemp).toHaveLength(0);
    });

    it('uploads a valid DOCX archive and validates OOXML structure', async () => {
      const app = buildIsolatedApp();
      const user = await createAuthenticatedSession(app, {
        name: 'Bob',
        email: 'bob-docx@lensvault.dev',
      });

      const docxBuffer = createValidDocxBuffer();
      const res = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', user.cookieHeader)
        .set('X-CSRF-Token', user.csrfToken)
        .attach('file', docxBuffer, { filename: 'policy_v1.docx', contentType: DOCX_MIME });

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        title: 'policy v1',
        originalFileName: 'policy_v1.docx',
        mimeType: DOCX_MIME,
        fileExtension: '.docx',
        fileSize: docxBuffer.length,
        status: DocumentStatus.UPLOADED,
      });
    });

    it('rejects unsupported extensions, mismatched MIME, fake PDF signatures, generic ZIPs, XLSX disguised as DOCX, and empty files', async () => {
      const app = buildIsolatedApp();
      const user = await createAuthenticatedSession(app, {
        name: 'Validator',
        email: 'validator@lensvault.dev',
      });

      const upload = (buf: Buffer, filename: string, contentType: string) =>
        request(app)
          .post('/api/v1/documents')
          .set('Origin', CLIENT_ORIGIN)
          .set('Cookie', user.cookieHeader)
          .set('X-CSRF-Token', user.csrfToken)
          .attach('file', buf, { filename, contentType });

      // 1. Unsupported extension
      const txtRes = await upload(Buffer.from('plain text'), 'notes.txt', 'text/plain');
      expect(txtRes.status).toBe(415);

      // 2. Mismatched MIME type
      const mimeRes = await upload(createValidPdfBuffer(), 'notes.pdf', 'image/png');
      expect(mimeRes.status).toBe(415);

      // 3. Invalid PDF signature (text file renamed to .pdf)
      const fakePdfRes = await upload(Buffer.from('Not actually a PDF'), 'fake.pdf', PDF_MIME);
      expect(fakePdfRes.status).toBe(415);

      // 4. Truncated PDF missing %%EOF
      const truncatedPdfRes = await upload(
        Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'),
        'truncated.pdf',
        PDF_MIME,
      );
      expect(truncatedPdfRes.status).toBe(415);

      // 5. Generic ZIP archive renamed to .docx
      const genericZip = buildZipArchive([
        { name: 'readme.txt', content: Buffer.from('Just a zip') },
      ]);
      const zipRes = await upload(genericZip, 'archive.docx', DOCX_MIME);
      expect(zipRes.status).toBe(415);

      // 6. Non-Word OOXML archive (e.g. XLSX) renamed to .docx
      const fakeSpreadsheetDocx = buildZipArchive([
        {
          name: '[Content_Types].xml',
          content: Buffer.from(
            '<Types><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
          ),
        },
        { name: 'word/document.xml', content: Buffer.from('<fake/>') },
      ]);
      const xlsxRes = await upload(fakeSpreadsheetDocx, 'sheet.docx', DOCX_MIME);
      expect(xlsxRes.status).toBe(415);

      // 7. Empty 0-byte file
      const emptyRes = await upload(Buffer.alloc(0), 'empty.pdf', PDF_MIME);
      expect(emptyRes.status).toBe(422);

      // Nothing persisted on disk or in DB
      expect(await DocumentModel.countDocuments()).toBe(0);
      const remainingTemp = await fs.readdir(tempDir).catch(() => []);
      expect(remainingTemp).toHaveLength(0);
    });

    it('enforces configured maximum file size and handles malformed multipart / unexpected fields', async () => {
      const app = buildIsolatedApp(256); // 256-byte cap for limit testing
      const user = await createAuthenticatedSession(app, {
        name: 'Limits',
        email: 'limits@lensvault.dev',
      });

      const oversizedPdf = createValidPdfBuffer('x'.repeat(500));
      const oversizedRes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', user.cookieHeader)
        .set('X-CSRF-Token', user.csrfToken)
        .attach('file', oversizedPdf, { filename: 'large.pdf', contentType: PDF_MIME });

      expect(oversizedRes.status).toBe(413);
      expect(oversizedRes.body.error.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);

      // Unexpected upload field name
      const unexpectedFieldRes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', user.cookieHeader)
        .set('X-CSRF-Token', user.csrfToken)
        .attach('attachment', Buffer.from('small'), { filename: 'a.pdf', contentType: PDF_MIME });

      expect(unexpectedFieldRes.status).toBe(400);

      // Malformed multipart boundary
      const malformedRes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', user.cookieHeader)
        .set('X-CSRF-Token', user.csrfToken)
        .set('Content-Type', 'multipart/form-data; boundary=invalid-boundary')
        .send('not-valid-multipart-payload');

      expect(malformedRes.status).toBe(400);
    });
  });

  describe('Authentication, Ownership Isolation & Listing/Details', () => {
    it('rejects unauthenticated requests and isolates listing, details, and deletion per user', async () => {
      const app = buildIsolatedApp();
      const unauthRes = await request(app).get('/api/v1/documents');
      expect(unauthRes.status).toBe(401);

      const unauthUploadRes = await request(app)
        .post('/api/v1/documents')
        .attach('file', createValidPdfBuffer(), { filename: 'doc.pdf', contentType: PDF_MIME });
      expect(unauthUploadRes.status).toBe(401);

      const userA = await createAuthenticatedSession(app, {
        name: 'User A',
        email: 'usera-docs@lensvault.dev',
      });
      const userB = await createAuthenticatedSession(app, {
        name: 'User B',
        email: 'userb-docs@lensvault.dev',
      });

      // User A attempts to spoof ownerId/userId in body
      const uploadARes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', userA.cookieHeader)
        .set('X-CSRF-Token', userA.csrfToken)
        .field('ownerId', userB.userId)
        .field('userId', userB.userId)
        .field('title', 'Alpha Plan')
        .attach('file', createValidPdfBuffer('alpha'), {
          filename: 'alpha.pdf',
          contentType: PDF_MIME,
        });

      expect(uploadARes.status).toBe(201);
      expect(uploadARes.body.data.ownerId).toBe(userA.userId);
      const docAId = uploadARes.body.data.id as string;

      // User B uploads their own document
      const uploadBRes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', userB.cookieHeader)
        .set('X-CSRF-Token', userB.csrfToken)
        .field('title', 'Beta Plan')
        .attach('file', createValidDocxBuffer(), {
          filename: 'beta.docx',
          contentType: DOCX_MIME,
        });

      expect(uploadBRes.status).toBe(201);
      const docBId = uploadBRes.body.data.id as string;

      // Listing returns only own documents
      const listARes = await request(app)
        .get('/api/v1/documents?sort=title_asc&status=uploaded')
        .set('Cookie', userA.cookieHeader);

      expect(listARes.status).toBe(200);
      expect(listARes.body.data.items).toHaveLength(1);
      expect(listARes.body.data.items[0].id).toBe(docAId);
      expect(listARes.body.data.pagination).toMatchObject({
        page: 1,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
      });

      // Cross-user detail access returns 404
      const crossDetailRes = await request(app)
        .get(`/api/v1/documents/${docBId}`)
        .set('Cookie', userA.cookieHeader);
      expect(crossDetailRes.status).toBe(404);

      // Owner detail access returns document + version history without storageKey
      const ownerDetailRes = await request(app)
        .get(`/api/v1/documents/${docAId}`)
        .set('Cookie', userA.cookieHeader);
      expect(ownerDetailRes.status).toBe(200);
      expect(ownerDetailRes.body.data.document.id).toBe(docAId);
      expect(ownerDetailRes.body.data.versions).toHaveLength(1);
      expect(ownerDetailRes.body.data.versions[0].storageKey).toBeUndefined();

      // Cross-user deletion returns 404 and leaves User B's file untouched
      const crossDeleteRes = await request(app)
        .delete(`/api/v1/documents/${docBId}`)
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', userA.cookieHeader)
        .set('X-CSRF-Token', userA.csrfToken);
      expect(crossDeleteRes.status).toBe(404);

      const docBInDb = await DocumentModel.findById(docBId).exec();
      expect(docBInDb).not.toBeNull();
      if (docBInDb) {
        expect(await storageProvider.exists(docBInDb.storageKey)).toBe(true);
      }

      // Owner deletion removes both private file and DB metadata
      const deleteARes = await request(app)
        .delete(`/api/v1/documents/${docAId}`)
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', userA.cookieHeader)
        .set('X-CSRF-Token', userA.csrfToken);
      expect(deleteARes.status).toBe(200);
      expect(await DocumentModel.findById(docAId).exec()).toBeNull();
      expect(await DocumentVersionModel.countDocuments({ documentId: docAId })).toBe(0);
    });
  });

  describe('Storage & Database Consistency & Failure Handling', () => {
    it('prevents DB record creation when storage fails and cleans up stored file if DB creation fails', async () => {
      const ownerId = new mongoose.Types.ObjectId();

      // 1. Storage failure
      const failingStorage: StorageProvider = {
        providerName: 'local',
        generateStorageKey: (id, ext) => storageProvider.generateStorageKey(id, ext),
        save: vi.fn().mockRejectedValue(new InternalServerError('Disk full')),
        saveBuffer: vi.fn().mockRejectedValue(new InternalServerError('Disk full')),
        readBuffer: vi.fn().mockRejectedValue(new InternalServerError('Disk error')),
        delete: vi.fn().mockResolvedValue({ existed: false }),
        exists: vi.fn().mockResolvedValue(false),
      };

      const tempFile1 = path.join(sandboxRootDir, 'fail-storage.pdf');
      await fs.writeFile(tempFile1, createValidPdfBuffer());

      const serviceWithFailingStorage = new DocumentService({
        storageProvider: failingStorage,
        maxFileSizeBytes: 1024 * 1024,
      });

      await expect(
        serviceWithFailingStorage.uploadDocument({
          ownerId,
          file: { path: tempFile1, originalname: 'fail.pdf', mimetype: PDF_MIME },
        }),
      ).rejects.toThrow('Disk full');
      expect(await DocumentModel.countDocuments()).toBe(0);

      // 2. Database failure after storage succeeds triggers compensating file delete
      const failingVersionRepo = new DocumentVersionRepository();
      vi.spyOn(failingVersionRepo, 'create').mockRejectedValue(new Error('DB write error'));

      const savedKeys: string[] = [];
      const spyStorage: StorageProvider = {
        providerName: 'local',
        generateStorageKey: (id, ext) => storageProvider.generateStorageKey(id, ext),
        save: async (input) => {
          savedKeys.push(input.storageKey);
          return storageProvider.save(input);
        },
        saveBuffer: (input) => storageProvider.saveBuffer(input),
        readBuffer: (key) => storageProvider.readBuffer(key),
        delete: (key) => storageProvider.delete(key),
        exists: (key) => storageProvider.exists(key),
      };

      const tempFile2 = path.join(sandboxRootDir, 'fail-db.pdf');
      await fs.writeFile(tempFile2, createValidPdfBuffer());

      const serviceWithFailingDb = new DocumentService({
        storageProvider: spyStorage,
        versionRepo: failingVersionRepo,
        maxFileSizeBytes: 1024 * 1024,
      });

      await expect(
        serviceWithFailingDb.uploadDocument({
          ownerId,
          file: { path: tempFile2, originalname: 'fail-db.pdf', mimetype: PDF_MIME },
        }),
      ).rejects.toThrow('DB write error');

      expect(savedKeys).toHaveLength(1);
      const savedKey = savedKeys[0];
      if (savedKey) {
        expect(await storageProvider.exists(savedKey)).toBe(false);
      }
      expect(await DocumentModel.countDocuments()).toBe(0);
    });

    it('handles missing file safely during deletion and preserves retryable DELETING record when storage delete fails', async () => {
      const app = buildIsolatedApp();
      const user = await createAuthenticatedSession(app, {
        name: 'Retry Owner',
        email: 'retry@lensvault.dev',
      });

      const uploadRes = await request(app)
        .post('/api/v1/documents')
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', user.cookieHeader)
        .set('X-CSRF-Token', user.csrfToken)
        .attach('file', createValidPdfBuffer(), { filename: 'retry.pdf', contentType: PDF_MIME });

      const docId = uploadRes.body.data.id as string;
      const docRecord = await DocumentModel.findById(docId).exec();
      expect(docRecord).not.toBeNull();

      // A. Storage deletion failure leaves DB record in DELETING state (does not orphan stored file)
      const flakyStorage: StorageProvider = {
        providerName: 'local',
        generateStorageKey: (id, ext) => storageProvider.generateStorageKey(id, ext),
        save: (input) => storageProvider.save(input),
        saveBuffer: (input) => storageProvider.saveBuffer(input),
        readBuffer: (key) => storageProvider.readBuffer(key),
        delete: vi.fn().mockRejectedValue(new InternalServerError('Storage timeout')),
        exists: (key) => storageProvider.exists(key),
      };

      const serviceWithFailingDelete = new DocumentService({
        storageProvider: flakyStorage,
        documentRepo: new DocumentRepository(),
        versionRepo: new DocumentVersionRepository(),
      });

      await expect(
        serviceWithFailingDelete.deleteDocument(new mongoose.Types.ObjectId(user.userId), docId),
      ).rejects.toThrow('Storage timeout');

      const deletingDoc = await DocumentModel.findById(docId).exec();
      expect(deletingDoc?.status).toBe(DocumentStatus.DELETING);

      // B. If the stored file was manually removed/missing before retry, deletion succeeds cleanly
      if (docRecord) {
        await storageProvider.delete(docRecord.storageKey);
        expect(await storageProvider.exists(docRecord.storageKey)).toBe(false);
      }

      const retryRes = await request(app)
        .delete(`/api/v1/documents/${docId}`)
        .set('Origin', CLIENT_ORIGIN)
        .set('Cookie', user.cookieHeader)
        .set('X-CSRF-Token', user.csrfToken);

      expect(retryRes.status).toBe(200);
      expect(await DocumentModel.findById(docId).exec()).toBeNull();
    });

    it('blocks path traversal attempts in LocalStorageProvider', async () => {
      await expect(storageProvider.exists('../escape.pdf')).rejects.toThrow('Invalid storage key');
      await expect(storageProvider.delete('/etc/passwd')).rejects.toThrow('Invalid storage key');
      expect(() => storageProvider.generateStorageKey('../bad', '.pdf')).toThrow(
        'Invalid owner identifier',
      );
    });
  });
});
