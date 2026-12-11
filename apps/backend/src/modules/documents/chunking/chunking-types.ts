import type { ChunkType, ExtractionMethod } from '@lensvault/shared';

export interface ChunkingConfig {
  targetTokens: number;
  maxTokens: number;
  overlapTokens: number;
}

export interface TokenEstimator {
  countTokens(text: string): number;
}

export interface ChunkMetadataInput {
  sourceType: 'pdf' | 'docx';
  pageStart?: number;
  pageEnd?: number;
  headingPath: string[];
  containsTable: boolean;
  sectionTitle?: string;
  chunkType: ChunkType;
  extractionMethod: ExtractionMethod;
}

export interface DocumentChunkInput {
  documentId: string;
  documentVersionId: string;
  ownerId: string;
  chunkIndex: number;
  content: string;
  contentHash: string;
  tokenCount: number;
  metadata: ChunkMetadataInput;
}

export interface ChunkingResult {
  documentId: string;
  documentVersionId: string;
  ownerId: string;
  totalChunks: number;
  totalTokens: number;
  chunks: DocumentChunkInput[];
}
