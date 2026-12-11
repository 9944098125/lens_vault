import {
  ChunkType,
  DocumentStatus,
  ExtractionMethod,
  MessageRole,
  ProcessingStageStatus,
  VersionProcessingStatus,
} from '@lensvault/shared';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ConversationModel } from '../src/modules/conversations/conversation.model.js';
import { DocumentChunkModel } from '../src/modules/document-chunks/document-chunk.model.js';
import { DocumentVersionModel } from '../src/modules/document-versions/document-version.model.js';
import { DocumentModel } from '../src/modules/documents/document.model.js';
import { MessageModel } from '../src/modules/messages/message.model.js';
import { UserModel } from '../src/modules/users/user.model.js';
import {
  TEST_SHA256,
  clearTestDatabase,
  createTestEmbedding,
  setupTestDatabase,
  teardownTestDatabase,
} from './db-helper.js';

describe('Mongoose Models & Schema Integrity', () => {
  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it('normalizes user email, hides passwordHash in JSON, and enforces unique email', async () => {
    const user = await UserModel.create({
      name: 'Alice Example',
      email: '  Alice.Example@LensVault.DEV ',
      passwordHash: '$2b$10$hashedpasswordplaceholdervalue',
    });

    expect(user.email).toBe('alice.example@lensvault.dev');
    expect(user.isEmailVerified).toBe(false);
    expect(user.isActive).toBe(true);

    const json = user.toJSON() as Record<string, unknown>;
    expect(json.passwordHash).toBeUndefined();

    const fetched = await UserModel.findById(user._id).exec();
    expect(fetched?.passwordHash).toBeUndefined();

    await expect(
      UserModel.create({
        name: 'Duplicate Alice',
        email: 'alice.example@lensvault.dev',
        passwordHash: '$2b$10$anotherhash',
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('validates user schema required fields and email format', async () => {
    const invalidUser = new UserModel({
      name: 'A',
      email: 'not-an-email',
      passwordHash: 'hash',
    });

    await expect(invalidUser.validate()).rejects.toThrow(mongoose.Error.ValidationError);
  });

  it('validates document ownership, checksum, mimeType, and status enum', async () => {
    const user = await UserModel.create({
      name: 'Doc Owner',
      email: 'owner@lensvault.dev',
      passwordHash: '$2b$10$hash',
    });

    const doc = await DocumentModel.create({
      ownerId: user._id,
      title: 'Security Policy',
      originalFileName: 'security-policy.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 4096,
      storageKey: 'uploads/user-1/doc-uuid.pdf',
      checksum: TEST_SHA256,
      status: DocumentStatus.UPLOADING,
    });

    expect(doc.ownerId.toString()).toBe(user._id.toString());
    expect(doc.status).toBe(DocumentStatus.UPLOADING);

    const missingOwner = new DocumentModel({
      title: 'Orphan Doc',
      originalFileName: 'orphan.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 100,
      storageKey: 'key',
      checksum: TEST_SHA256,
    });
    await expect(missingOwner.validate()).rejects.toThrow(mongoose.Error.ValidationError);

    const invalidChecksum = new DocumentModel({
      ownerId: user._id,
      title: 'Bad Checksum',
      originalFileName: 'bad.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 100,
      storageKey: 'key',
      checksum: 'not-sha256',
    });
    await expect(invalidChecksum.validate()).rejects.toThrow(mongoose.Error.ValidationError);
  });

  it('enforces unique versionNumber per document while allowing separate documents to share version 1', async () => {
    const user = await UserModel.create({
      name: 'Version Owner',
      email: 'versions@lensvault.dev',
      passwordHash: '$2b$10$hash',
    });

    const docA = await DocumentModel.create({
      ownerId: user._id,
      title: 'Doc A',
      originalFileName: 'a.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 1024,
      storageKey: 'a-v1',
      checksum: TEST_SHA256,
    });

    const docB = await DocumentModel.create({
      ownerId: user._id,
      title: 'Doc B',
      originalFileName: 'b.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 1024,
      storageKey: 'b-v1',
      checksum: TEST_SHA256,
    });

    await DocumentVersionModel.create({
      documentId: docA._id,
      ownerId: user._id,
      versionNumber: 1,
      originalFileName: 'a.pdf',
      storageKey: 'a-v1',
      checksum: TEST_SHA256,
      fileSize: 1024,
      mimeType: 'application/pdf',
      processingStatus: VersionProcessingStatus.READY,
      extractedTextStatus: ProcessingStageStatus.COMPLETED,
      embeddingStatus: ProcessingStageStatus.COMPLETED,
    });

    await expect(
      DocumentVersionModel.create({
        documentId: docB._id,
        ownerId: user._id,
        versionNumber: 1,
        originalFileName: 'b.pdf',
        storageKey: 'b-v1',
        checksum: TEST_SHA256,
        fileSize: 1024,
        mimeType: 'application/pdf',
      }),
    ).resolves.toBeDefined();

    await expect(
      DocumentVersionModel.create({
        documentId: docA._id,
        ownerId: user._id,
        versionNumber: 1,
        originalFileName: 'a-dup.pdf',
        storageKey: 'a-v1-dup',
        checksum: TEST_SHA256,
        fileSize: 1024,
        mimeType: 'application/pdf',
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('validates chunk version uniqueness and exact embedding dimensions', async () => {
    const user = await UserModel.create({
      name: 'Chunk Owner',
      email: 'chunks@lensvault.dev',
      passwordHash: '$2b$10$hash',
    });

    const doc = await DocumentModel.create({
      ownerId: user._id,
      title: 'Handbook',
      originalFileName: 'handbook.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 2048,
      storageKey: 'handbook-v1',
      checksum: TEST_SHA256,
    });

    const version = await DocumentVersionModel.create({
      documentId: doc._id,
      ownerId: user._id,
      versionNumber: 1,
      originalFileName: 'handbook.pdf',
      storageKey: 'handbook-v1',
      checksum: TEST_SHA256,
      fileSize: 2048,
      mimeType: 'application/pdf',
    });

    const validChunk = await DocumentChunkModel.create({
      ownerId: user._id,
      documentId: doc._id,
      documentVersionId: version._id,
      chunkIndex: 0,
      content: 'All documents are strictly isolated by ownerId.',
      embedding: createTestEmbedding(1536),
      tokenCount: 9,
      pageNumber: 1,
      pageRange: { start: 1, end: 1 },
      metadata: {
        sectionTitle: 'Privacy Architecture',
        headingPath: ['Overview', 'Privacy Architecture'],
        sourcePage: 1,
        chunkType: ChunkType.PARAGRAPH,
        extractionMethod: ExtractionMethod.PDFJS,
      },
    });

    expect(validChunk.embedding).toHaveLength(1536);

    await expect(
      DocumentChunkModel.create({
        ownerId: user._id,
        documentId: doc._id,
        documentVersionId: version._id,
        chunkIndex: 0,
        content: 'Duplicate chunk index in same version',
        embedding: createTestEmbedding(1536),
        tokenCount: 6,
        pageNumber: 1,
        metadata: {
          headingPath: [],
          chunkType: ChunkType.PARAGRAPH,
          extractionMethod: ExtractionMethod.PDFJS,
        },
      }),
    ).rejects.toMatchObject({ code: 11000 });

    const wrongDimensions = new DocumentChunkModel({
      ownerId: user._id,
      documentId: doc._id,
      documentVersionId: version._id,
      chunkIndex: 1,
      content: 'Wrong vector size',
      embedding: [0.1, 0.2, 0.3],
      tokenCount: 3,
      pageNumber: 1,
      metadata: {
        headingPath: [],
        chunkType: ChunkType.PARAGRAPH,
        extractionMethod: ExtractionMethod.PDFJS,
      },
    });

    await expect(wrongDimensions.validate()).rejects.toThrow(mongoose.Error.ValidationError);
  });

  it('validates conversation and message citation structure', async () => {
    const user = await UserModel.create({
      name: 'Chat User',
      email: 'chat@lensvault.dev',
      passwordHash: '$2b$10$hash',
    });

    const doc = await DocumentModel.create({
      ownerId: user._id,
      title: 'Compliance Guide',
      originalFileName: 'compliance.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 1024,
      storageKey: 'compliance-v1',
      checksum: TEST_SHA256,
    });

    const version = await DocumentVersionModel.create({
      documentId: doc._id,
      ownerId: user._id,
      versionNumber: 1,
      originalFileName: 'compliance.pdf',
      storageKey: 'compliance-v1',
      checksum: TEST_SHA256,
      fileSize: 1024,
      mimeType: 'application/pdf',
    });

    const chunk = await DocumentChunkModel.create({
      ownerId: user._id,
      documentId: doc._id,
      documentVersionId: version._id,
      chunkIndex: 0,
      content: 'Deletion removes chunks, versions, and source files.',
      embedding: createTestEmbedding(1536),
      tokenCount: 8,
      pageNumber: 2,
      metadata: {
        headingPath: ['Deletion'],
        chunkType: ChunkType.PARAGRAPH,
        extractionMethod: ExtractionMethod.PDFJS,
      },
    });

    const conversation = await ConversationModel.create({
      ownerId: user._id,
      title: 'Deletion Policy Questions',
      documentIds: [doc._id],
    });

    const message = await MessageModel.create({
      conversationId: conversation._id,
      ownerId: user._id,
      role: MessageRole.ASSISTANT,
      content: 'Deletion removes chunks, versions, and source files [1].',
      retrievedChunkIds: [chunk._id],
      citations: [
        {
          documentId: doc._id,
          documentVersionId: version._id,
          chunkId: chunk._id,
          documentTitle: doc.title,
          pageNumber: 2,
          quotedText: 'Deletion removes chunks, versions, and source files.',
          relevanceScore: 0.95,
        },
      ],
      model: 'openai/gpt-4o-mini',
      tokenUsage: {
        promptTokens: 120,
        completionTokens: 25,
        totalTokens: 145,
      },
    });

    expect(message.citations).toHaveLength(1);
    expect(message.citations[0]?.pageNumber).toBe(2);
    expect(message.citations[0]?.relevanceScore).toBe(0.95);
  });
});
