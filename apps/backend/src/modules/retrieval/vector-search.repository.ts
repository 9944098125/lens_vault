import { ErrorCode } from '@lensvault/shared';
import type { PipelineStage } from 'mongoose';
import { ATLAS_VECTOR_SEARCH_CONFIG } from '../../config/database.js';
import { DocumentChunkModel } from '../document-chunks/document-chunk.model.js';
import { STAGING_CHUNK_INDEX_OFFSET } from '../document-chunks/document-chunk.repository.js';
import { RetrievalError } from './retrieval-errors.js';
import type {
  RawVectorSearchCandidate,
  VectorSearchExecutor,
  VectorSearchQueryInput,
} from './retrieval-types.js';

export function buildAtlasVectorSearchPipeline(input: VectorSearchQueryInput): PipelineStage[] {
  return [
    {
      $vectorSearch: {
        index: ATLAS_VECTOR_SEARCH_CONFIG.indexName,
        path: ATLAS_VECTOR_SEARCH_CONFIG.embeddingPath,
        queryVector: input.queryVector,
        numCandidates: input.numCandidates,
        limit: input.limit,
        filter: input.preFilter,
      },
    },
    {
      $match: {
        ownerId: input.preFilter.ownerId,
        documentVersionId: input.preFilter.documentVersionId,
        ...(input.preFilter.documentId ? { documentId: input.preFilter.documentId } : {}),
        chunkIndex: { $lt: STAGING_CHUNK_INDEX_OFFSET },
        'embeddingMetadata.model': input.expectedModel,
        'embeddingMetadata.dimensions': input.expectedDimensions,
      },
    },
    {
      $project: {
        _id: 1,
        ownerId: 1,
        documentId: 1,
        documentVersionId: 1,
        chunkIndex: 1,
        content: 1,
        contentHash: 1,
        tokenCount: 1,
        pageNumber: 1,
        pageRange: 1,
        metadata: 1,
        embeddingMetadata: 1,
        score: { $meta: 'vectorSearchScore' },
      },
    },
  ];
}

function isAtlasVectorSearchUnsupportedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const record = error as { code?: unknown; codeName?: unknown; message?: unknown };
  const message = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return (
    record.code === 40324 ||
    record.code === 6047401 ||
    message.includes('$vectorsearch') ||
    message.includes('atlas search') ||
    message.includes('index not found')
  );
}

/**
 * Executes MongoDB Atlas $vectorSearch against document_chunks using mandatory
 * ownerId and active documentVersionId pre-filters. Explicitly fails safely when Atlas
 * Vector Search is unavailable rather than substituting an unindexed MongoDB scan.
 */
export class AtlasVectorSearchExecutor implements VectorSearchExecutor {
  public async searchSimilarChunks(
    input: VectorSearchQueryInput,
  ): Promise<RawVectorSearchCandidate[]> {
    const pipeline = buildAtlasVectorSearchPipeline(input);

    try {
      return await DocumentChunkModel.aggregate<RawVectorSearchCandidate>(pipeline).exec();
    } catch (error) {
      if (isAtlasVectorSearchUnsupportedError(error)) {
        throw new RetrievalError({
          reason: 'VECTOR_SEARCH_UNAVAILABLE',
          message:
            'Vector search index is unavailable in the current database deployment. Deploy Atlas Vector Search index "document_chunks_vector_index" before querying.',
          statusCode: 503,
          code: ErrorCode.SERVICE_UNAVAILABLE,
        });
      }

      throw new RetrievalError({
        reason: 'VECTOR_SEARCH_FAILED',
        message: 'Document similarity retrieval failed unexpectedly',
        statusCode: 500,
        code: ErrorCode.DATABASE_ERROR,
        isOperational: false,
      });
    }
  }
}

export const atlasVectorSearchExecutor = new AtlasVectorSearchExecutor();
