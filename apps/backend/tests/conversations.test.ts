import {
  ChunkType,
  DocumentStatus,
  ExtractionMethod,
  MessageRole,
  ProcessingStageStatus,
  VersionProcessingStatus,
} from '@lensvault/shared';
import crypto from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { ConversationModel } from '../src/modules/conversations/conversation.model.js';
import { ConversationService } from '../src/modules/conversations/conversation.service.js';
import { DocumentChunkModel } from '../src/modules/document-chunks/document-chunk.model.js';
import { documentChunkRepository } from '../src/modules/document-chunks/document-chunk.repository.js';
import { DocumentVersionModel } from '../src/modules/document-versions/document-version.model.js';
import { DocumentModel } from '../src/modules/documents/document.model.js';
import type { EmbeddingProvider } from '../src/modules/embeddings/embedding-types.js';
import { MessageModel } from '../src/modules/messages/message.model.js';
import {
  type AnswerGenerationProvider,
  type GeneratedLlmAnswer,
  type LlmGenerateAnswerInput,
  QaError,
  QaService,
} from '../src/modules/qa/index.js';
import {
  type RawVectorSearchCandidate,
  RetrievalService,
  type VectorSearchExecutor,
  type VectorSearchQueryInput,
} from '../src/modules/retrieval/index.js';
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from './db-helper.js';

const CLIENT_ORIGIN = env.CLIENT_URL;
const DIMS = env.EMBEDDING_DIMENSIONS;
const EMBED_MODEL = env.AI_EMBEDDING_MODEL;
const CHAT_MODEL = env.AI_CHAT_MODEL;

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeVector(weights: [number, number, number]): number[] {
  const vec = new Array<number>(DIMS).fill(0);
  vec[0] = weights[0];
  vec[1] = weights[1];
  vec[2] = weights[2];
  return vec;
}

function cosine(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return Number((dot / (Math.sqrt(normA) * Math.sqrt(normB))).toFixed(6));
}

function extractCookies(setCookieHeader: string[] | string | undefined): Record<string, string> {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const jar: Record<string, string> = {};
  for (const entry of list) {
    const [pair] = entry.split(';');
    if (!pair) continue;
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    jar[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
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

class MockQueryProvider implements EmbeddingProvider {
  public readonly model = EMBED_MODEL;
  public readonly dimensions = DIMS;
  private readonly queryVec = makeVector([1, 0, 0]);

  public async embedDocuments(texts: string[]): Promise<number[][]> {
    return texts.map(() => this.queryVec);
  }

  public async embedQuery(): Promise<number[]> {
    return this.queryVec;
  }
}

class MongoPreFilteredExecutor implements VectorSearchExecutor {
  public async searchSimilarChunks(
    input: VectorSearchQueryInput,
  ): Promise<RawVectorSearchCandidate[]> {
    const filter: Record<string, unknown> = {
      ownerId: input.preFilter.ownerId,
      documentVersionId: input.preFilter.documentVersionId,
      ...(input.preFilter.documentId ? { documentId: input.preFilter.documentId } : {}),
      'embeddingMetadata.model': input.expectedModel,
      'embeddingMetadata.dimensions': input.expectedDimensions,
      embedding: { $exists: true },
    };

    const docs = await DocumentChunkModel.find(filter).lean().exec();
    return docs
      .map((doc) => ({
        _id: doc._id,
        ownerId: doc.ownerId,
        documentId: doc.documentId,
        documentVersionId: doc.documentVersionId,
        chunkIndex: doc.chunkIndex,
        content: doc.content,
        contentHash: doc.contentHash,
        tokenCount: doc.tokenCount,
        pageNumber: doc.pageNumber,
        pageRange: doc.pageRange,
        metadata: doc.metadata,
        embeddingMetadata: doc.embeddingMetadata,
        score: cosine(input.queryVector, doc.embedding ?? []),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, input.limit);
  }
}

class ControllableAnswerProvider implements AnswerGenerationProvider {
  public readonly model = CHAT_MODEL;
  public shouldFail = false;

  public async generateAnswer(input: LlmGenerateAnswerInput): Promise<GeneratedLlmAnswer> {
    if (this.shouldFail) {
      throw new QaError({
        reason: 'QA_PROVIDER_TIMEOUT',
        message: 'Answer generation request timed out before completion',
        statusCode: 504,
      });
    }

    const match = /chunk_id="([^"]+)"/.exec(input.userPrompt);
    const chunkId = match?.[1] ?? 'none';

    return {
      rawContent: JSON.stringify({
        answer: 'Grounded finding: audit controls require MFA on all production access.',
        citedChunkIds: [chunkId],
        insufficientEvidence: false,
      }),
      model: CHAT_MODEL,
      tokenUsage: { promptTokens: 80, completionTokens: 18, totalTokens: 98 },
    };
  }
}

async function seedIndexedPdf(ownerId: string, title: string, content: string) {
  const doc = await DocumentModel.create({
    ownerId,
    title,
    originalFileName: `${title.toLowerCase().replace(/\s+/g, '-')}.pdf`,
    mimeType: 'application/pdf',
    fileExtension: '.pdf',
    fileSize: 2048,
    storageKey: `${ownerId}/${crypto.randomUUID()}.pdf`,
    checksum: sha256(`${ownerId}:${title}:${Math.random()}`),
    status: DocumentStatus.INDEXED,
    totalPages: 4,
    totalChunks: 1,
  });

  const version = await DocumentVersionModel.create({
    documentId: doc._id,
    ownerId,
    versionNumber: 1,
    originalFileName: doc.originalFileName,
    storageKey: doc.storageKey,
    checksum: doc.checksum,
    fileSize: 2048,
    mimeType: 'application/pdf',
    processingStatus: VersionProcessingStatus.INDEXED,
    extractedTextStatus: ProcessingStageStatus.COMPLETED,
    embeddingStatus: ProcessingStageStatus.COMPLETED,
    embeddingModel: EMBED_MODEL,
    embeddingDimensions: DIMS,
    totalPages: 4,
    totalChunks: 1,
  });

  await DocumentModel.updateOne(
    { _id: doc._id },
    { $set: { currentVersionId: version._id } },
  ).exec();

  const [chunk] = await documentChunkRepository.insertManyForVersion(
    ownerId,
    doc._id,
    version._id,
    [
      {
        chunkIndex: 0,
        content,
        contentHash: sha256(content),
        embedding: makeVector([1, 0, 0]),
        tokenCount: 14,
        pageNumber: 3,
        pageRange: { start: 3, end: 3 },
        metadata: {
          sourceType: 'pdf',
          containsTable: false,
          sectionTitle: 'Access Policy',
          headingPath: ['Security', 'Access Policy'],
          chunkType: ChunkType.PARAGRAPH,
          extractionMethod: ExtractionMethod.PDFJS,
        },
      },
    ],
  );

  if (chunk) {
    await documentChunkRepository.saveBatchEmbeddingsForOwner({
      ownerId,
      documentId: doc._id,
      documentVersionId: version._id,
      updates: [
        {
          chunkId: chunk._id,
          embedding: makeVector([1, 0, 0]),
          embeddingMetadata: {
            model: EMBED_MODEL,
            dimensions: DIMS,
            contentHash: chunk.contentHash,
            generatedAt: new Date(),
          },
        },
      ],
    });
  }

  return { doc, version, chunk };
}

describe('Conversations Persistence, RAG Chat Orchestration & Security API', () => {
  beforeAll(async () => {
    await setupTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it('supports conversation CRUD, owner isolation, RAG message persistence, failure recovery, pagination, and cascade delete', async () => {
    const retrievalService = new RetrievalService({
      embeddingProvider: new MockQueryProvider(),
      vectorSearchExecutor: new MongoPreFilteredExecutor(),
    });
    const answerProvider = new ControllableAnswerProvider();
    const qaService = new QaService({
      retrievalService,
      llmProvider: answerProvider,
      minRetrievalScore: 0.25,
    });
    const qaSpy = vi.spyOn(qaService, 'answerQuestion');
    const convService = new ConversationService({ qaService });

    const app = createApp({
      v1: {
        conversations: {
          service: convService,
          messageRateLimit: 1000,
        },
      },
    });

    const alice = await signupSession(app, 'Alice Chat', 'alice-chat@lensvault.dev');
    const bob = await signupSession(app, 'Bob Chat', 'bob-chat@lensvault.dev');

    // Unauthenticated request rejected (401)
    const unauthRes = await request(app).get('/api/v1/conversations');
    expect(unauthRes.status).toBe(401);

    const aliceDoc = await seedIndexedPdf(
      alice.userId,
      'Security Audit 2026',
      'Audit controls require MFA on all production access.',
    );
    const bobDoc = await seedIndexedPdf(
      bob.userId,
      'Bob Confidential Doc',
      'Bob internal payroll notes.',
    );

    // 1. Reject creating a conversation referencing another user's document (403)
    const crossDocCreateRes = await request(app)
      .post('/api/v1/conversations')
      .set('Origin', CLIENT_ORIGIN)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ title: 'Cross-tenant attempt', documentIds: [bobDoc.doc._id.toString()] });
    expect(crossDocCreateRes.status).toBe(403);

    // 2. Create two conversations for Alice and one for Bob
    const conv1Res = await request(app)
      .post('/api/v1/conversations')
      .set('Origin', CLIENT_ORIGIN)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ documentIds: [aliceDoc.doc._id.toString()] });
    expect(conv1Res.status).toBe(201);
    const conv1Id = conv1Res.body.data.id as string;
    expect(conv1Res.body.data.title).toBe('New Conversation');

    await new Promise((r) => setTimeout(r, 15));

    const conv2Res = await request(app)
      .post('/api/v1/conversations')
      .set('Origin', CLIENT_ORIGIN)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ title: 'Quarterly Risk Thread' });
    expect(conv2Res.status).toBe(201);
    const conv2Id = conv2Res.body.data.id as string;

    const bobConvRes = await request(app)
      .post('/api/v1/conversations')
      .set('Origin', CLIENT_ORIGIN)
      .set('Cookie', bob.cookieHeader)
      .set('X-CSRF-Token', bob.csrfToken)
      .send({ title: 'Bob Private Thread' });
    expect(bobConvRes.status).toBe(201);

    // 3. List conversations scoped strictly to Alice, ordered by most recent + pagination check
    const listPage1 = await request(app)
      .get('/api/v1/conversations?page=1&limit=1')
      .set('Cookie', alice.cookieHeader);
    expect(listPage1.status).toBe(200);
    expect(listPage1.body.data.items).toHaveLength(1);
    expect(listPage1.body.data.items[0].id).toBe(conv2Id);
    expect(listPage1.body.data.pagination).toMatchObject({
      page: 1,
      limit: 1,
      totalItems: 2,
      totalPages: 2,
      hasNextPage: true,
    });

    // 4. Reject invalid/cross-user document selection on sendMessage BEFORE persisting user message
    const invalidScopeSend = await request(app)
      .post(`/api/v1/conversations/${conv1Id}/messages`)
      .set('Origin', CLIENT_ORIGIN)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({
        question: 'Probe Bob doc',
        documentIds: [bobDoc.doc._id.toString()],
      });
    expect(invalidScopeSend.status).toBe(403);
    expect(await MessageModel.countDocuments({ conversationId: conv1Id })).toBe(0);

    // 5. Reject cross-user conversation read, message append, and delete (404)
    expect(
      (await request(app).get(`/api/v1/conversations/${conv1Id}`).set('Cookie', bob.cookieHeader))
        .status,
    ).toBe(404);

    expect(
      (
        await request(app)
          .post(`/api/v1/conversations/${conv1Id}/messages`)
          .set('Origin', CLIENT_ORIGIN)
          .set('Cookie', bob.cookieHeader)
          .set('X-CSRF-Token', bob.csrfToken)
          .send({ question: 'Hijack' })
      ).status,
    ).toBe(404);

    expect(
      (
        await request(app)
          .delete(`/api/v1/conversations/${conv1Id}`)
          .set('Origin', CLIENT_ORIGIN)
          .set('Cookie', bob.cookieHeader)
          .set('X-CSRF-Token', bob.csrfToken)
      ).status,
    ).toBe(404);

    // 6. RAG provider failure preserves user message cleanly without saving misleading assistant response
    answerProvider.shouldFail = true;
    const failedSendRes = await request(app)
      .post(`/api/v1/conversations/${conv1Id}/messages`)
      .set('Origin', CLIENT_ORIGIN)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ question: 'What MFA rules apply?' });
    expect(failedSendRes.status).toBe(504);

    const afterFailureGet = await request(app)
      .get(`/api/v1/conversations/${conv1Id}`)
      .set('Cookie', alice.cookieHeader);
    expect(afterFailureGet.status).toBe(200);
    expect(afterFailureGet.body.data.messages).toHaveLength(1);
    expect(afterFailureGet.body.data.messages[0]).toMatchObject({
      role: MessageRole.USER,
      content: 'What MFA rules apply?',
    });
    expect(afterFailureGet.body.data.conversation.title).toBe('What MFA rules apply?');

    // 7. Retry/send succeeds, invokes QaService, persists assistant answer + verified citations
    answerProvider.shouldFail = false;
    const successSendRes = await request(app)
      .post(`/api/v1/conversations/${conv1Id}/messages`)
      .set('Origin', CLIENT_ORIGIN)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ question: 'Confirm MFA rules from Security Audit' });
    expect(successSendRes.status).toBe(201);
    expect(qaSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: alice.userId,
        documentIds: [aliceDoc.doc._id.toString()],
      }),
    );

    expect(successSendRes.body.data.assistantMessage).toMatchObject({
      role: MessageRole.ASSISTANT,
      insufficientEvidence: false,
      model: CHAT_MODEL,
    });
    expect(successSendRes.body.data.assistantMessage.citations).toHaveLength(1);
    expect(successSendRes.body.data.assistantMessage.citations[0]).toMatchObject({
      documentId: aliceDoc.doc._id.toString(),
      documentVersionId: aliceDoc.version._id.toString(),
      chunkId: aliceDoc.chunk?._id.toString(),
      pageNumber: 3,
      heading: 'Access Policy',
    });

    // Ordering now puts conv1Id ahead of conv2Id because conv1 had more recent message activity!
    const listOrdered = await request(app)
      .get('/api/v1/conversations')
      .set('Cookie', alice.cookieHeader);
    expect(listOrdered.status).toBe(200);
    expect(listOrdered.body.data.items.map((c: { id: string }) => c.id)).toEqual([
      conv1Id,
      conv2Id,
    ]);

    // 8. Delete conversation removes both conversation and all saved messages
    const delRes = await request(app)
      .delete(`/api/v1/conversations/${conv1Id}`)
      .set('Origin', CLIENT_ORIGIN)
      .set('Cookie', alice.cookieHeader)
      .set('X-CSRF-Token', alice.csrfToken);
    expect(delRes.status).toBe(200);
    expect(await ConversationModel.countDocuments({ _id: conv1Id })).toBe(0);
    expect(await MessageModel.countDocuments({ conversationId: conv1Id })).toBe(0);
  });
});
