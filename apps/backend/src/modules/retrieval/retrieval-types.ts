import type { ChunkType, ExtractionMethod } from '@lensvault/shared';
import type { Types } from 'mongoose';
import type { IdInput } from '../../common/utils/object-id.js';
import type { VectorSearchPreFilter } from '../../integrations/database/vector-search.js';
import type {
  IChunkEmbeddingMetadata,
  IPageRange,
} from '../document-chunks/document-chunk.model.js';

export interface RetrievalConfig {
  defaultTopK: number;
  maxTopK: number;
  candidateLimit: number;
  minScore: number;
  maxContextChars: number;
}

export interface RetrieveRelevantChunksInput {
  ownerId: IdInput;
  query: string;
  documentIds?: string[];
  topK?: number;
  minScore?: number;
  maxContextChars?: number;
}

export interface IndexedDocumentVersionContext {
  documentId: Types.ObjectId;
  documentVersionId: Types.ObjectId;
  versionNumber: number;
  documentTitle: string;
  originalFileName: string;
  embeddingModel: string | null;
  embeddingDimensions: number | null;
}

export interface RawVectorSearchCandidate {
  _id: Types.ObjectId | string;
  ownerId: Types.ObjectId | string;
  documentId: Types.ObjectId | string;
  documentVersionId: Types.ObjectId | string;
  chunkIndex: number;
  content: string;
  contentHash?: string;
  tokenCount: number;
  pageNumber: number | null;
  pageRange?: IPageRange | null;
  metadata: {
    sourceType?: 'pdf' | 'docx';
    containsTable?: boolean;
    sectionTitle?: string | null;
    headingPath: string[];
    sourcePage?: number | null;
    chunkType: ChunkType;
    extractionMethod: ExtractionMethod;
  };
  embeddingMetadata?: IChunkEmbeddingMetadata | null;
  score: number;
}

export interface VectorSearchQueryInput {
  queryVector: number[];
  preFilter: VectorSearchPreFilter;
  numCandidates: number;
  limit: number;
  expectedModel: string;
  expectedDimensions: number;
}

export interface VectorSearchExecutor {
  searchSimilarChunks(input: VectorSearchQueryInput): Promise<RawVectorSearchCandidate[]>;
}
