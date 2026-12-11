import {
  ChunkType,
  DocumentStatus,
  ExtractionMethod,
  MessageRole,
  VersionProcessingStatus,
} from '@lensvault/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ForbiddenError, NotFoundError } from '../src/common/errors/app-error.js';
import { conversationRepository } from '../src/modules/conversations/conversation.repository.js';
import { documentChunkRepository } from '../src/modules/document-chunks/document-chunk.repository.js';
import { documentVersionRepository } from '../src/modules/document-versions/document-version.repository.js';
import { documentRepository } from '../src/modules/documents/document.repository.js';
import { messageRepository } from '../src/modules/messages/message.repository.js';
import { userRepository } from '../src/modules/users/user.repository.js';
import {
  TEST_SHA256,
  clearTestDatabase,
  createTestEmbedding,
  setupTestDatabase,
  teardownTestDatabase,
} from './db-helper.js';

describe('Ownership-Scoped Repositories', () => {
  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it('prevents cross-user access across documents, versions, chunks, conversations, and messages', async () => {
    const userA = await userRepository.create({
      name: 'User A',
      email: 'usera@lensvault.dev',
      passwordHash: '$2b$10$hashA',
    });

    const userB = await userRepository.create({
      name: 'User B',
      email: 'userb@lensvault.dev',
      passwordHash: '$2b$10$hashB',
    });

    const docA = await documentRepository.create({
      ownerId: userA._id,
      title: 'User A Secret Plan',
      originalFileName: 'plan.pdf',
      mimeType: 'application/pdf',
      fileExtension: '.pdf',
      fileSize: 512,
      storageKey: 'user-a/plan-v1.pdf',
      checksum: TEST_SHA256,
    });

    expect(await documentRepository.findByIdForOwner(docA._id, userB._id)).toBeNull();
    expect(await documentRepository.findByIdForOwner(docA._id, userA._id)).not.toBeNull();

    await expect(
      documentVersionRepository.create({
        documentId: docA._id,
        ownerId: userB._id,
        versionNumber: 1,
        originalFileName: 'hijack.pdf',
        storageKey: 'hijack',
        checksum: TEST_SHA256,
        fileSize: 100,
        mimeType: 'application/pdf',
      }),
    ).rejects.toThrow(NotFoundError);

    const version1 = await documentVersionRepository.create({
      documentId: docA._id,
      ownerId: userA._id,
      versionNumber: 1,
      originalFileName: 'plan.pdf',
      storageKey: 'user-a/plan-v1.pdf',
      checksum: TEST_SHA256,
      fileSize: 512,
      mimeType: 'application/pdf',
      processingStatus: VersionProcessingStatus.READY,
    });

    const version2 = await documentVersionRepository.create({
      documentId: docA._id,
      ownerId: userA._id,
      versionNumber: 2,
      originalFileName: 'plan-v2.pdf',
      storageKey: 'user-a/plan-v2.pdf',
      checksum: TEST_SHA256,
      fileSize: 640,
      mimeType: 'application/pdf',
      processingStatus: VersionProcessingStatus.READY,
    });

    await documentRepository.setCurrentVersionForOwner(
      docA._id,
      userA._id,
      version2._id,
      DocumentStatus.READY,
    );

    await documentChunkRepository.insertManyForVersion(userA._id, docA._id, version1._id, [
      {
        chunkIndex: 0,
        content: 'Obsolete v1 content',
        embedding: createTestEmbedding(1536, 0.1),
        tokenCount: 3,
        pageNumber: 1,
        metadata: {
          headingPath: [],
          chunkType: ChunkType.PARAGRAPH,
          extractionMethod: ExtractionMethod.PDFJS,
        },
      },
    ]);

    const v2Chunks = await documentChunkRepository.insertManyForVersion(
      userA._id,
      docA._id,
      version2._id,
      [
        {
          chunkIndex: 0,
          content: 'Current v2 content',
          embedding: createTestEmbedding(1536, 0.2),
          tokenCount: 3,
          pageNumber: 1,
          metadata: {
            headingPath: [],
            chunkType: ChunkType.PARAGRAPH,
            extractionMethod: ExtractionMethod.PDFJS,
          },
        },
      ],
    );

    expect(v2Chunks).toHaveLength(1);
    expect(await documentChunkRepository.findByVersionForOwner(userB._id, version2._id)).toEqual(
      [],
    );

    const retrievalFilter = documentChunkRepository.buildRetrievalFilter(
      userA._id,
      [version2._id],
      [docA._id],
    );
    expect(retrievalFilter.ownerId.toString()).toBe(userA._id.toString());
    expect(retrievalFilter.documentVersionId.$in.map((id) => id.toString())).toEqual([
      version2._id.toString(),
    ]);

    await expect(
      conversationRepository.create({
        ownerId: userB._id,
        title: 'Cross-user probe',
        documentIds: [docA._id],
      }),
    ).rejects.toThrow(ForbiddenError);

    const convoA = await conversationRepository.create({
      ownerId: userA._id,
      title: 'User A Thread',
      documentIds: [docA._id],
    });

    await expect(
      messageRepository.create({
        conversationId: convoA._id,
        ownerId: userB._id,
        role: MessageRole.USER,
        content: 'Unauthorized message',
      }),
    ).rejects.toThrow(NotFoundError);

    await messageRepository.create({
      conversationId: convoA._id,
      ownerId: userA._id,
      role: MessageRole.SYSTEM,
      content: 'Internal system instructions never shown to client',
    });

    await messageRepository.create({
      conversationId: convoA._id,
      ownerId: userA._id,
      role: MessageRole.USER,
      content: 'Summarize plan',
    });

    const visibleMessages = await messageRepository.listByConversationForOwner(
      convoA._id,
      userA._id,
    );
    expect(visibleMessages).toHaveLength(1);
    expect(visibleMessages[0]?.role).toBe(MessageRole.USER);
  });
});
