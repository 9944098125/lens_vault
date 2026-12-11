import { env } from './env.js';

export const DATABASE_CONNECTION_OPTIONS = {
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45_000,
  maxPoolSize: 10,
  minPoolSize: 1,
  autoIndex: env.NODE_ENV !== 'production',
} as const;

/**
 * Planned MongoDB Atlas Vector Search index configuration for document_chunks.
 * Atlas Vector Search indexes must be created separately in MongoDB Atlas (UI, CLI,
 * or Atlas Admin API); standard Mongoose schema indexes do not create vector indexes.
 */
export const ATLAS_VECTOR_SEARCH_CONFIG = {
  collectionName: 'document_chunks',
  indexName: 'document_chunks_vector_index',
  embeddingPath: 'embedding',
  similarity: 'cosine',
  dimensions: env.EMBEDDING_DIMENSIONS,
  requiredFilterFields: ['ownerId', 'documentId', 'documentVersionId'] as const,
} as const;

export interface AtlasVectorSearchIndexDefinition {
  name: string;
  type: 'vectorSearch';
  definition: {
    fields: Array<
      | {
          type: 'vector';
          path: string;
          numDimensions: number;
          similarity: 'cosine';
        }
      | {
          type: 'filter';
          path: string;
        }
    >;
  };
}

export function buildAtlasVectorSearchIndexDefinition(
  dimensions: number = ATLAS_VECTOR_SEARCH_CONFIG.dimensions,
): AtlasVectorSearchIndexDefinition {
  return {
    name: ATLAS_VECTOR_SEARCH_CONFIG.indexName,
    type: 'vectorSearch',
    definition: {
      fields: [
        {
          type: 'vector',
          path: ATLAS_VECTOR_SEARCH_CONFIG.embeddingPath,
          numDimensions: dimensions,
          similarity: ATLAS_VECTOR_SEARCH_CONFIG.similarity,
        },
        ...ATLAS_VECTOR_SEARCH_CONFIG.requiredFilterFields.map((fieldPath) => ({
          type: 'filter' as const,
          path: fieldPath,
        })),
      ],
    },
  };
}
