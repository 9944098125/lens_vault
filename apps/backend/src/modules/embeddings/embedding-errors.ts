import { ErrorCode } from '@lensvault/shared';
import { AppError } from '../../common/errors/app-error.js';

export type EmbeddingFailureReason =
  | 'CHUNKING_NOT_READY'
  | 'NO_CHUNKS_FOUND'
  | 'INVALID_EMBEDDING_INPUT'
  | 'INVALID_EMBEDDING_RESPONSE'
  | 'DIMENSION_MISMATCH'
  | 'NON_FINITE_VECTOR'
  | 'PROVIDER_AUTH_ERROR'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'CONCURRENT_EMBEDDING'
  | 'PERSISTENCE_FAILED'
  | 'UNEXPECTED_EMBEDDING_ERROR';

export class EmbeddingError extends AppError {
  public readonly reason: EmbeddingFailureReason;
  public readonly isRetryable: boolean;

  constructor(params: {
    reason: EmbeddingFailureReason;
    message: string;
    statusCode?: number;
    code?: ErrorCode;
    isOperational?: boolean;
    isRetryable?: boolean;
  }) {
    super({
      message: params.message,
      statusCode: params.statusCode ?? 502,
      code: params.code ?? ErrorCode.SERVICE_UNAVAILABLE,
      isOperational: params.isOperational ?? true,
    });
    this.reason = params.reason;
    this.isRetryable = params.isRetryable ?? false;
  }
}
