import { DEFAULT_EMBEDDING_DIMENSIONS, ErrorCode } from '@lensvault/shared';
import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  PermissionDeniedError,
  RateLimitError,
} from 'openai';
import { env } from '../../config/env.js';
import { EmbeddingError } from '../../modules/embeddings/embedding-errors.js';
import type { EmbeddingProvider } from '../../modules/embeddings/embedding-types.js';
import { validateEmbeddingBatchResponse } from '../../modules/embeddings/embedding-validation.js';

export interface OpenAIEmbeddingsClient {
  embeddings: {
    create(params: { model: string; input: string[]; dimensions?: number }): Promise<unknown>;
  };
}

export interface OpenAIEmbeddingProviderOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  dimensions?: number;
  timeoutMs?: number;
  client?: OpenAIEmbeddingsClient;
}

interface RawEmbeddingItem {
  index: number;
  embedding: unknown;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseProviderEmbeddingItems(rawResponse: unknown, expectedCount: number): unknown[] {
  if (!isPlainRecord(rawResponse) || !Array.isArray(rawResponse.data)) {
    throw new EmbeddingError({
      reason: 'INVALID_EMBEDDING_RESPONSE',
      message: 'Embedding provider returned a malformed response payload',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: false,
    });
  }

  const items = rawResponse.data;
  if (items.length !== expectedCount) {
    throw new EmbeddingError({
      reason: 'INVALID_EMBEDDING_RESPONSE',
      message: `Embedding provider returned ${items.length} items for ${expectedCount} inputs`,
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: false,
    });
  }

  const orderedVectors: unknown[] = new Array<unknown>(expectedCount);
  const seenIndices = new Set<number>();

  for (const item of items) {
    if (!isPlainRecord(item)) {
      throw new EmbeddingError({
        reason: 'INVALID_EMBEDDING_RESPONSE',
        message: 'Embedding provider response item is malformed',
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
        isRetryable: false,
      });
    }

    const candidate = item as Partial<RawEmbeddingItem>;
    if (
      typeof candidate.index !== 'number' ||
      !Number.isInteger(candidate.index) ||
      candidate.index < 0 ||
      candidate.index >= expectedCount ||
      seenIndices.has(candidate.index)
    ) {
      throw new EmbeddingError({
        reason: 'INVALID_EMBEDDING_RESPONSE',
        message: 'Embedding provider returned invalid or duplicate item indices',
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
        isRetryable: false,
      });
    }

    seenIndices.add(candidate.index);
    orderedVectors[candidate.index] = candidate.embedding;
  }

  return orderedVectors;
}

function mapProviderError(error: unknown): EmbeddingError {
  if (error instanceof EmbeddingError) {
    return error;
  }

  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    return new EmbeddingError({
      reason: 'PROVIDER_AUTH_ERROR',
      message: 'Embedding provider authentication failed; verify server AI API configuration',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: false,
    });
  }

  if (error instanceof RateLimitError) {
    return new EmbeddingError({
      reason: 'PROVIDER_RATE_LIMIT',
      message: 'Embedding provider rate limit exceeded; retry scheduled later',
      statusCode: 429,
      code: ErrorCode.RATE_LIMIT_EXCEEDED,
      isRetryable: true,
    });
  }

  if (error instanceof APIConnectionTimeoutError) {
    return new EmbeddingError({
      reason: 'PROVIDER_TIMEOUT',
      message: 'Embedding provider request timed out',
      statusCode: 504,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: true,
    });
  }

  if (error instanceof APIConnectionError) {
    return new EmbeddingError({
      reason: 'PROVIDER_ERROR',
      message: 'Embedding provider connection error occurred',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: true,
    });
  }

  if (error instanceof APIError) {
    const status = error.status;
    if (status === 401 || status === 403) {
      return new EmbeddingError({
        reason: 'PROVIDER_AUTH_ERROR',
        message: 'Embedding provider authentication failed; verify server AI API configuration',
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
        isRetryable: false,
      });
    }
    if (status === 429) {
      return new EmbeddingError({
        reason: 'PROVIDER_RATE_LIMIT',
        message: 'Embedding provider rate limit exceeded; retry scheduled later',
        statusCode: 429,
        code: ErrorCode.RATE_LIMIT_EXCEEDED,
        isRetryable: true,
      });
    }
    if (status !== undefined && status >= 500) {
      return new EmbeddingError({
        reason: 'PROVIDER_ERROR',
        message: `Embedding provider returned upstream error status ${status}`,
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
        isRetryable: true,
      });
    }
    return new EmbeddingError({
      reason: 'PROVIDER_ERROR',
      message: 'Embedding provider rejected the embedding request',
      statusCode: 502,
      code: ErrorCode.SERVICE_UNAVAILABLE,
      isRetryable: false,
    });
  }

  if (error instanceof Error) {
    const lowerMsg = error.message.toLowerCase();
    if (
      lowerMsg.includes('timeout') ||
      lowerMsg.includes('timed out') ||
      lowerMsg.includes('abort')
    ) {
      return new EmbeddingError({
        reason: 'PROVIDER_TIMEOUT',
        message: 'Embedding provider request timed out',
        statusCode: 504,
        code: ErrorCode.SERVICE_UNAVAILABLE,
        isRetryable: true,
      });
    }
  }

  return new EmbeddingError({
    reason: 'PROVIDER_ERROR',
    message: 'Unexpected embedding provider error',
    statusCode: 502,
    code: ErrorCode.SERVICE_UNAVAILABLE,
    isRetryable: false,
    isOperational: false,
  });
}

/**
 * OpenAI-SDK-backed EmbeddingProvider supporting direct OpenAI APIs and OpenRouter
 * via configured env.AI_BASE_URL, env.AI_EMBEDDING_MODEL, and env.EMBEDDING_DIMENSIONS.
 */
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  public readonly model: string;
  public readonly dimensions: number;
  private readonly client: OpenAIEmbeddingsClient;

  constructor(options: OpenAIEmbeddingProviderOptions = {}) {
    this.model = options.model ?? env.AI_EMBEDDING_MODEL;
    this.dimensions = options.dimensions ?? env.EMBEDDING_DIMENSIONS;

    if (options.client) {
      this.client = options.client;
      return;
    }

    const apiKey = options.apiKey ?? env.AI_API_KEY;
    if (!apiKey || apiKey.trim().length === 0) {
      throw new EmbeddingError({
        reason: 'PROVIDER_AUTH_ERROR',
        message: 'Embedding API key is not configured on the server',
        statusCode: 500,
        code: ErrorCode.INTERNAL_ERROR,
        isRetryable: false,
      });
    }

    this.client = new OpenAI({
      apiKey,
      baseURL: options.baseUrl ?? env.AI_BASE_URL,
      timeout: options.timeoutMs ?? env.EMBEDDING_REQUEST_TIMEOUT_MS,
      maxRetries: 0,
    });
  }

  public async embedDocuments(texts: string[]): Promise<number[][]> {
    if (!Array.isArray(texts)) {
      throw new EmbeddingError({
        reason: 'INVALID_EMBEDDING_INPUT',
        message: 'Embedding input must be an array of text strings',
        statusCode: 400,
        code: ErrorCode.BAD_REQUEST,
      });
    }

    if (texts.length === 0) {
      return [];
    }

    const normalizedTexts = texts.map((text) => text.trim());
    if (normalizedTexts.some((text) => text.length === 0)) {
      throw new EmbeddingError({
        reason: 'INVALID_EMBEDDING_INPUT',
        message: 'Embedding input cannot contain empty text items',
        statusCode: 422,
        code: ErrorCode.VALIDATION_ERROR,
      });
    }

    try {
      const requestParams: { model: string; input: string[]; dimensions?: number } = {
        model: this.model,
        input: normalizedTexts,
      };

      if (
        this.dimensions !== DEFAULT_EMBEDDING_DIMENSIONS ||
        this.model.includes('text-embedding-3')
      ) {
        requestParams.dimensions = this.dimensions;
      }

      const rawResponse = await this.client.embeddings.create(requestParams);
      const orderedVectors = parseProviderEmbeddingItems(rawResponse, normalizedTexts.length);
      return validateEmbeddingBatchResponse(
        orderedVectors,
        normalizedTexts.length,
        this.dimensions,
      );
    } catch (error) {
      throw mapProviderError(error);
    }
  }

  public async embedQuery(text: string): Promise<number[]> {
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      throw new EmbeddingError({
        reason: 'INVALID_EMBEDDING_INPUT',
        message: 'Query text cannot be empty when generating an embedding',
        statusCode: 422,
        code: ErrorCode.VALIDATION_ERROR,
      });
    }

    const [vector] = await this.embedDocuments([trimmed]);
    if (!vector) {
      throw new EmbeddingError({
        reason: 'INVALID_EMBEDDING_RESPONSE',
        message: 'Embedding provider returned no vector for query input',
        statusCode: 502,
        code: ErrorCode.SERVICE_UNAVAILABLE,
      });
    }
    return vector;
  }
}
