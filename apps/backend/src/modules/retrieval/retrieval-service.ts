import { ErrorCode, type RetrievalSearchResponse } from '@lensvault/shared';
import { BadRequestError } from '../../common/errors/app-error.js';
import { toObjectId } from '../../common/utils/object-id.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { OpenAIEmbeddingProvider } from '../../integrations/ai/openai-embedding.provider.js';
import { buildVectorSearchPreFilter } from '../../integrations/database/vector-search.js';
import { type DocumentRepository, documentRepository } from '../documents/document.repository.js';
import { EmbeddingError } from '../embeddings/embedding-errors.js';
import type { EmbeddingProvider } from '../embeddings/embedding-types.js';
import { validateEmbeddingVector } from '../embeddings/embedding-validation.js';
import { RetrievalError } from './retrieval-errors.js';
import {
  deduplicateRetrievalCandidates,
  selectAndRankRetrievalResults,
  validateAndFormatRetrievalCandidates,
} from './retrieval-ranking.js';
import type {
  IndexedDocumentVersionContext,
  RetrieveRelevantChunksInput,
  VectorSearchExecutor,
} from './retrieval-types.js';
import { atlasVectorSearchExecutor } from './vector-search.repository.js';

export interface RetrievalServiceDependencies {
  embeddingProvider?: EmbeddingProvider;
  vectorSearchExecutor?: VectorSearchExecutor;
  documentRepo?: DocumentRepository;
  defaultTopK?: number;
  maxTopK?: number;
  candidateLimit?: number;
  minScore?: number;
  maxContextChars?: number;
}

export class RetrievalService {
  private embeddingProvider?: EmbeddingProvider;
  private readonly vectorSearchExecutor: VectorSearchExecutor;
  private readonly documentRepo: DocumentRepository;
  private readonly defaultTopK: number;
  private readonly maxTopK: number;
  private readonly candidateLimit: number;
  private readonly minScore: number;
  private readonly maxContextChars: number;

  constructor(deps: RetrievalServiceDependencies = {}) {
    this.embeddingProvider = deps.embeddingProvider;
    this.vectorSearchExecutor = deps.vectorSearchExecutor ?? atlasVectorSearchExecutor;
    this.documentRepo = deps.documentRepo ?? documentRepository;
    this.defaultTopK = deps.defaultTopK ?? env.RETRIEVAL_DEFAULT_TOP_K;
    this.maxTopK = deps.maxTopK ?? env.RETRIEVAL_MAX_TOP_K;
    this.candidateLimit = deps.candidateLimit ?? env.RETRIEVAL_CANDIDATE_LIMIT;
    this.minScore = deps.minScore ?? env.RETRIEVAL_MIN_SCORE;
    this.maxContextChars = deps.maxContextChars ?? env.RETRIEVAL_MAX_CONTEXT_CHARS;
  }

  private getEmbeddingProvider(): EmbeddingProvider {
    if (!this.embeddingProvider) {
      this.embeddingProvider = new OpenAIEmbeddingProvider();
    }
    return this.embeddingProvider;
  }

  public async retrieveRelevantChunks(
    input: RetrieveRelevantChunksInput,
  ): Promise<RetrievalSearchResponse> {
    const ownerObjectId = toObjectId(input.ownerId, 'ownerId');
    const ownerIdString = ownerObjectId.toString();

    const normalizedQuery = input.query.trim();
    if (!normalizedQuery) {
      throw new BadRequestError('Search query cannot be empty');
    }

    const requestedTopK = input.topK ?? this.defaultTopK;
    const effectiveTopK = Math.max(1, Math.min(requestedTopK, this.maxTopK));
    const effectiveMinScore =
      input.minScore !== undefined ? Math.max(0, Math.min(1, input.minScore)) : this.minScore;
    const effectiveMaxContextChars = Math.max(
      1,
      Math.min(input.maxContextChars ?? this.maxContextChars, this.maxContextChars),
    );
    const effectiveCandidateLimit = Math.max(effectiveTopK, this.candidateLimit);

    const provider = this.getEmbeddingProvider();

    // Enforce ownership and active non-deleted, non-superseded version scope up front.
    const activeContexts = await this.documentRepo.resolveRetrievableDocumentsForOwner(
      ownerObjectId,
      input.documentIds,
    );

    if (activeContexts.length === 0) {
      return {
        query: normalizedQuery,
        results: [],
        metadata: {
          returnedCount: 0,
          candidateCount: 0,
          topK: effectiveTopK,
          searchedDocumentCount: 0,
          model: provider.model,
          dimensions: provider.dimensions,
          totalContextCharacters: 0,
        },
      };
    }

    // Fail safely when stored version embeddings were generated with an incompatible model/dimension.
    for (const ctx of activeContexts) {
      if (
        (ctx.embeddingModel !== null && ctx.embeddingModel !== provider.model) ||
        (ctx.embeddingDimensions !== null && ctx.embeddingDimensions !== provider.dimensions)
      ) {
        throw new RetrievalError({
          reason: 'EMBEDDING_MODEL_MISMATCH',
          message:
            'Configured embedding model or dimensions do not match indexed document embeddings',
          statusCode: 500,
          code: ErrorCode.INTERNAL_ERROR,
        });
      }
    }

    let queryVector: number[];
    try {
      const rawVector = await provider.embedQuery(normalizedQuery);
      queryVector = validateEmbeddingVector(rawVector, provider.dimensions);
    } catch (error) {
      if (error instanceof RetrievalError) {
        throw error;
      }
      if (
        error instanceof EmbeddingError &&
        (error.reason === 'DIMENSION_MISMATCH' ||
          error.reason === 'NON_FINITE_VECTOR' ||
          error.reason === 'INVALID_EMBEDDING_RESPONSE')
      ) {
        throw new RetrievalError({
          reason: 'INVALID_QUERY_EMBEDDING',
          message: error.message,
          statusCode: 502,
          code: ErrorCode.SERVICE_UNAVAILABLE,
        });
      }

      throw new RetrievalError({
        reason: 'QUERY_EMBEDDING_FAILED',
        message: 'Unable to generate query embedding for semantic search',
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
      });
    }

    const versionMap = new Map<string, IndexedDocumentVersionContext>(
      activeContexts.map((ctx) => [ctx.documentVersionId.toString(), ctx]),
    );

    const preFilter = buildVectorSearchPreFilter({
      ownerId: ownerObjectId,
      documentVersionIds: activeContexts.map((ctx) => ctx.documentVersionId),
      documentIds: activeContexts.map((ctx) => ctx.documentId),
    });

    const rawCandidates = await this.vectorSearchExecutor.searchSimilarChunks({
      queryVector,
      preFilter,
      numCandidates: effectiveCandidateLimit,
      limit: Math.min(effectiveCandidateLimit, effectiveTopK * 3),
      expectedModel: provider.model,
      expectedDimensions: provider.dimensions,
    });

    const validated = validateAndFormatRetrievalCandidates({
      candidates: rawCandidates,
      ownerId: ownerIdString,
      versionMap,
      expectedModel: provider.model,
      expectedDimensions: provider.dimensions,
      minScore: effectiveMinScore,
    });

    const deduplicated = deduplicateRetrievalCandidates(validated);
    const { results, totalContextCharacters } = selectAndRankRetrievalResults({
      candidates: deduplicated,
      topK: effectiveTopK,
      maxContextChars: effectiveMaxContextChars,
    });

    logger.info(
      {
        ownerId: ownerIdString,
        topK: effectiveTopK,
        candidateCount: rawCandidates.length,
        returnedCount: results.length,
        searchedDocumentCount: activeContexts.length,
        model: provider.model,
        dimensions: provider.dimensions,
      },
      'Completed secure vector retrieval query',
    );

    return {
      query: normalizedQuery,
      results,
      metadata: {
        returnedCount: results.length,
        candidateCount: rawCandidates.length,
        topK: effectiveTopK,
        searchedDocumentCount: activeContexts.length,
        model: provider.model,
        dimensions: provider.dimensions,
        totalContextCharacters,
      },
    };
  }
}

export const retrievalService = new RetrievalService();
