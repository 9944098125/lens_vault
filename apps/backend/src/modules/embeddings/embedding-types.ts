export interface ChunkEmbeddingMetadata {
  model: string;
  dimensions: number;
  contentHash: string;
  generatedAt: Date;
}

export interface EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  embedDocuments(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

export interface EmbeddingConfig {
  model: string;
  dimensions: number;
  batchSize: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  requestTimeoutMs: number;
}

export interface EmbeddingJobSummary {
  documentId: string;
  documentVersionId: string;
  ownerId: string;
  totalChunks: number;
  embeddedChunks: number;
  skippedChunks: number;
  model: string;
  dimensions: number;
}
