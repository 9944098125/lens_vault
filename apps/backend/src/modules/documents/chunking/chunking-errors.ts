import { ErrorCode } from '@lensvault/shared';
import { AppError } from '../../../common/errors/app-error.js';

export type ChunkingFailureReason =
  | 'EXTRACTION_NOT_READY'
  | 'MISSING_EXTRACTION_ARTIFACT'
  | 'INVALID_CHUNKING_CONFIG'
  | 'EMPTY_EXTRACTED_CONTENT'
  | 'CONCURRENT_CHUNKING'
  | 'PERSISTENCE_FAILED'
  | 'UNEXPECTED_CHUNKING_ERROR';

export class ChunkingError extends AppError {
  public readonly reason: ChunkingFailureReason;

  constructor(params: {
    reason: ChunkingFailureReason;
    message: string;
    statusCode?: number;
    code?: ErrorCode;
    isOperational?: boolean;
  }) {
    super({
      message: params.message,
      statusCode: params.statusCode ?? 422,
      code: params.code ?? ErrorCode.VALIDATION_ERROR,
      isOperational: params.isOperational ?? true,
    });
    this.reason = params.reason;
  }
}
