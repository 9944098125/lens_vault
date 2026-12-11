import { ErrorCode } from '../enums/index.js';
import type { ApiErrorDetail, ApiErrorPayload } from '../types/api.js';

export class SharedAppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details?: ApiErrorDetail[];
  public readonly isOperational: boolean;

  constructor(params: {
    message: string;
    code?: ErrorCode;
    statusCode?: number;
    details?: ApiErrorDetail[];
    isOperational?: boolean;
  }) {
    super(params.message);
    this.name = this.constructor.name;
    this.code = params.code ?? ErrorCode.INTERNAL_ERROR;
    this.statusCode = params.statusCode ?? 500;
    this.details = params.details;
    this.isOperational = params.isOperational ?? true;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  public toJSON(requestId?: string): ApiErrorPayload {
    return {
      code: this.code,
      message: this.message,
      ...(this.details && this.details.length > 0 ? { details: this.details } : {}),
      ...(requestId ? { requestId } : {}),
    };
  }
}
