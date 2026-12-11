import { ErrorCode } from '@lensvault/shared';
import { AppError } from '../../common/errors/app-error.js';

export type RetrievalFailureReason =
  | 'EMBEDDING_MODEL_MISMATCH'
  | 'QUERY_EMBEDDING_FAILED'
  | 'INVALID_QUERY_EMBEDDING'
  | 'VECTOR_SEARCH_UNAVAILABLE'
  | 'VECTOR_SEARCH_FAILED'
  | 'RETRIEVAL_VALIDATION_FAILED';

export class RetrievalError extends AppError {
  public readonly reason: RetrievalFailureReason;

  constructor(params: {
    reason: RetrievalFailureReason;
    message: string;
    statusCode?: number;
    code?: ErrorCode;
    isOperational?: boolean;
  }) {
    super({
      message: params.message,
      statusCode: params.statusCode ?? 500,
      code: params.code ?? ErrorCode.INTERNAL_ERROR,
      isOperational: params.isOperational ?? true,
    });
    this.reason = params.reason;
  }
}
