import { createHash } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';

// Configure isolated test environment BEFORE dynamically importing backend modules
process.env.NODE_ENV = 'test';
process.env.PORT = process.env.E2E_BACKEND_PORT ?? '5055';
process.env.CLIENT_URL = process.env.E2E_FRONTEND_URL ?? 'http://localhost:3100';
process.env.MONGODB_URI =
  process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/lensvault_e2e_test';
process.env.JWT_ACCESS_SECRET = 'e2e-access-secret-key-at-least-32-characters-long';
process.env.JWT_REFRESH_SECRET = 'e2e-refresh-secret-key-at-least-32-characters-long';
process.env.BCRYPT_SALT_ROUNDS = '4';
process.env.AI_API_KEY = 'e2e-deterministic-stub-key';
process.env.AI_BASE_URL = 'https://openrouter.ai/api/v1';
process.env.EMBEDDING_DIMENSIONS = '1536';
process.env.QA_MIN_RETRIEVAL_SCORE = '0.05';
process.env.UPLOAD_DIR = path.resolve(import.meta.dirname, '../uploads-e2e');
process.env.UPLOAD_TEMP_DIR = path.resolve(import.meta.dirname, '../uploads-e2e/.tmp');

const DIMS = 1536;

function embedTextDeterministically(text: string): number[] {
  const vec = new Array<number>(DIMS).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
  for (const token of tokens) {
    const digest = createHash('sha256').update(token, 'utf8').digest();
    const bucket = ((digest[0] ?? 0) * 256 + (digest[1] ?? 0)) % DIMS;
    const sign = ((digest[2] ?? 0) & 1) === 0 ? 1 : -1;
    vec[bucket] = (vec[bucket] ?? 0) + sign;
  }

  let normSq = 0;
  for (const value of vec) {
    normSq += value * value;
  }
  if (normSq === 0) {
    vec[0] = 1;
    return vec;
  }
  const norm = Math.sqrt(normSq);
  return vec.map((value) => value / norm);
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

function parseExcerptsFromPrompt(userPrompt: string): Array<{ chunkId: string; body: string }> {
  const results: Array<{ chunkId: string; body: string }> = [];
  const regex =
    /<document_excerpt\b[^>]*\bchunk_id="([^"]+)"[^>]*>\n([\s\S]*?)\n<\/document_excerpt>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(userPrompt)) !== null) {
    const chunkId = match[1];
    const body = match[2];
    if (chunkId && body) {
      results.push({ chunkId, body });
    }
  }
  return results;
}

function extractQuestionFromPrompt(userPrompt: string): string {
  const match = /<user_question>\n([\s\S]*?)\n<\/user_question>/.exec(userPrompt);
  return match?.[1]?.trim() ?? '';
}

async function startE2eServer(): Promise<void> {
  const { default: mongoose } = await import('mongoose');
  const { createApp } = await import('../src/app.js');
  const { env } = await import('../src/config/env.js');
  const { disconnectDatabase, initializeDatabase } =
    await import('../src/integrations/database/connection.js');
  const { createLocalStorageProvider } =
    await import('../src/integrations/storage/local-storage.provider.js');
  const { DocumentExtractionJobRunner } = await import('../src/jobs/document-extraction.job.js');
  const { DocumentChunkingJobRunner } = await import('../src/jobs/document-chunking.job.js');
  const { DocumentEmbeddingJobRunner } = await import('../src/jobs/document-embedding.job.js');
  const { DocumentChunkModel } =
    await import('../src/modules/document-chunks/document-chunk.model.js');
  const { DocumentChunkingService } =
    await import('../src/modules/documents/chunking/chunking-service.js');
  const { DocumentExtractionService } =
    await import('../src/modules/documents/extraction/extraction-service.js');
  const { DocumentService } = await import('../src/modules/documents/document.service.js');
  const { DocumentEmbeddingService } =
    await import('../src/modules/embeddings/embedding-service.js');
  const { RetrievalService } = await import('../src/modules/retrieval/retrieval-service.js');
  const { QaService } = await import('../src/modules/qa/qa-service.js');
  const { ConversationService } =
    await import('../src/modules/conversations/conversation.service.js');

  await fs.rm(env.UPLOAD_DIR, { recursive: true, force: true }).catch(() => undefined);
  await fs.mkdir(env.UPLOAD_TEMP_DIR, { recursive: true, mode: 0o700 });

  await initializeDatabase(env.MONGODB_URI);
  if (mongoose.connection.db) {
    await mongoose.connection.db.dropDatabase();
  }

  const storageProvider = createLocalStorageProvider(env.UPLOAD_DIR);

  const e2eEmbeddingProvider = {
    model: env.AI_EMBEDDING_MODEL,
    dimensions: env.EMBEDDING_DIMENSIONS,
    async embedDocuments(texts: string[]): Promise<number[][]> {
      return texts.map((text) => embedTextDeterministically(text));
    },
    async embedQuery(text: string): Promise<number[]> {
      return embedTextDeterministically(text);
    },
  };

  const extractionService = new DocumentExtractionService({ storageProvider });
  const chunkingService = new DocumentChunkingService({ extractionService });
  const embeddingService = new DocumentEmbeddingService({ provider: e2eEmbeddingProvider });

  const embeddingJobRunner = new DocumentEmbeddingJobRunner({ embeddingService });
  const chunkingJobRunner = new DocumentChunkingJobRunner({
    chunkingService,
    onChunkingSuccess: (payload) => {
      embeddingJobRunner.enqueue(payload);
    },
  });
  const extractionJobRunner = new DocumentExtractionJobRunner({
    extractionService,
    onExtractionSuccess: (payload) => {
      chunkingJobRunner.enqueue(payload);
    },
  });

  const documentService = new DocumentService({
    storageProvider,
    extractionJobRunner,
    chunkingJobRunner,
    embeddingJobRunner,
    autoExtractOnUpload: true,
  });

  const vectorSearchExecutor = {
    async searchSimilarChunks(input: {
      queryVector: number[];
      preFilter: {
        ownerId: unknown;
        documentVersionId: { $in: unknown[] };
        documentId?: { $in: unknown[] };
      };
      limit: number;
      expectedModel: string;
      expectedDimensions: number;
    }) {
      const docs = await DocumentChunkModel.find({
        ownerId: input.preFilter.ownerId,
        documentVersionId: input.preFilter.documentVersionId,
        ...(input.preFilter.documentId ? { documentId: input.preFilter.documentId } : {}),
        'embeddingMetadata.model': input.expectedModel,
        'embeddingMetadata.dimensions': input.expectedDimensions,
        embedding: { $exists: true },
      })
        .lean()
        .exec();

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
          score: cosineSimilarity(input.queryVector, doc.embedding ?? []),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, input.limit);
    },
  };

  const retrievalService = new RetrievalService({
    embeddingProvider: e2eEmbeddingProvider,
    vectorSearchExecutor,
    minScore: 0,
  });

  const e2eChatProvider = {
    model: env.AI_CHAT_MODEL,
    async generateAnswer(input: { userPrompt: string }) {
      const question = extractQuestionFromPrompt(input.userPrompt);
      const excerpts = parseExcerptsFromPrompt(input.userPrompt);
      const questionWords = (question.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter(
        (w) =>
          ![
            'what',
            'when',
            'where',
            'which',
            'does',
            'this',
            'that',
            'with',
            'about',
            'from',
          ].includes(w),
      );

      let bestExcerpt: { chunkId: string; body: string } | null = null;
      let bestOverlap = 0;

      for (const excerpt of excerpts) {
        const lowerBody = excerpt.body.toLowerCase();
        let overlap = 0;
        for (const word of questionWords) {
          if (lowerBody.includes(word)) {
            overlap += 1;
          }
        }
        if (overlap > bestOverlap) {
          bestOverlap = overlap;
          bestExcerpt = excerpt;
        }
      }

      if (!bestExcerpt || bestOverlap === 0) {
        return {
          rawContent: JSON.stringify({
            answer: 'I could not find evidence in your selected documents answering that question.',
            citedChunkIds: [],
            insufficientEvidence: true,
          }),
          model: env.AI_CHAT_MODEL,
          tokenUsage: { promptTokens: 40, completionTokens: 16, totalTokens: 56 },
        };
      }

      const firstSentence = bestExcerpt.body.split(/[.!?]/)[0]?.trim() || bestExcerpt.body;
      return {
        rawContent: JSON.stringify({
          answer: `Based on your document, ${firstSentence} [source:${bestExcerpt.chunkId}].`,
          citedChunkIds: [bestExcerpt.chunkId],
          insufficientEvidence: false,
        }),
        model: env.AI_CHAT_MODEL,
        tokenUsage: { promptTokens: 85, completionTokens: 28, totalTokens: 113 },
      };
    },
  };

  const qaService = new QaService({
    retrievalService,
    llmProvider: e2eChatProvider,
    minRetrievalScore: 0.05,
  });

  const conversationService = new ConversationService({ qaService });

  const app = createApp({
    v1: {
      documents: {
        service: documentService,
        tempDir: env.UPLOAD_TEMP_DIR,
        uploadRateLimit: 1000,
        processingRateLimit: 1000,
      },
      retrieval: { service: retrievalService, searchRateLimit: 1000 },
      qa: { service: qaService, rateLimit: 1000 },
      conversations: { service: conversationService, messageRateLimit: 1000 },
    },
  });

  const server: http.Server = app.listen(env.PORT, () => {
    process.stdout.write(`LensVault E2E backend listening on http://localhost:${env.PORT}\n`);
  });

  const shutdown = async () => {
    server.close();
    await extractionJobRunner.drain();
    await chunkingJobRunner.drain();
    await embeddingJobRunner.drain();
    await disconnectDatabase();
    if (fsSync.existsSync(env.UPLOAD_DIR)) {
      await fs.rm(env.UPLOAD_DIR, { recursive: true, force: true }).catch(() => undefined);
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void startE2eServer();
