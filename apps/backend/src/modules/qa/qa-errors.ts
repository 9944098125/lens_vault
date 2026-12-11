import { ErrorCode } from '@lensvault/shared';
import { AppError } from '../../common/errors/app-error.js';

export type QaFailureReason =
  | 'QA_PROVIDER_AUTH_ERROR'
  | 'QA_PROVIDER_RATE_LIMIT'
  | 'QA_PROVIDER_TIMEOUT'
  | 'QA_PROVIDER_ERROR'
  | 'MALFORMED_MODEL_OUTPUT';

export class QaError extends AppError {
  public readonly reason: QaFailureReason;

  constructor(params: {
    reason: QaFailureReason;
    message: string;
    statusCode?: number;
    code?: ErrorCode;
    isOperational?: boolean;
  }) {
    super({
      message: params.message,
      statusCode: params.statusCode ?? 502,
      code: params.code ?? ErrorCode.SERVICE_UNAVAILABLE,
      isOperational: params.isOperational ?? true,
    });
    this.reason = params.reason;
  }
}
