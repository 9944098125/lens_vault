import { ErrorCode } from '@lensvault/shared';
import { EmbeddingError } from './embedding-errors.js';

/**
 * Validates that a vector is non-empty, matches the configured dimensions exactly
 * (never truncating or padding), and contains only finite numeric values.
 */
export function validateEmbeddingVector(vector: unknown, expectedDimensions: number): number[] {
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new EmbeddingError({
      reason: 'INVALID_EMBEDDING_RESPONSE',
      message: 'Embedding provider returned an empty or non-array vector',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: false,
    });
  }

  if (vector.length !== expectedDimensions) {
    throw new EmbeddingError({
      reason: 'DIMENSION_MISMATCH',
      message: `Embedding vector dimension mismatch: expected ${expectedDimensions}, received ${vector.length}`,
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: false,
    });
  }

  const validated: number[] = new Array<number>(expectedDimensions);
  for (let i = 0; i < vector.length; i += 1) {
    const value: unknown = vector[i];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new EmbeddingError({
        reason: 'NON_FINITE_VECTOR',
        message: 'Embedding vector contains a non-numeric, NaN, or infinite element',
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
        isRetryable: false,
      });
    }
    validated[i] = value;
  }

  return validated;
}

/**
 * Validates an entire batch of embedding vectors returned by an EmbeddingProvider,
 * enforcing strict 1:1 count parity and per-vector integrity.
 */
export function validateEmbeddingBatchResponse(
  vectors: unknown,
  expectedCount: number,
  expectedDimensions: number,
): number[][] {
  if (!Array.isArray(vectors)) {
    throw new EmbeddingError({
      reason: 'INVALID_EMBEDDING_RESPONSE',
      message: 'Embedding provider response must be an array of vectors',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: false,
    });
  }

  if (vectors.length !== expectedCount) {
    throw new EmbeddingError({
      reason: 'INVALID_EMBEDDING_RESPONSE',
      message: `Embedding batch count mismatch: expected ${expectedCount} vectors, received ${vectors.length}`,
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: false,
    });
  }

  return vectors.map((vector) => validateEmbeddingVector(vector, expectedDimensions));
}
