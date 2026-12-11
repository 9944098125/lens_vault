import { ErrorCode } from '@lensvault/shared';
import { AppError } from '../../../common/errors/app-error.js';

export type ExtractionFailureReason =
  | 'UNSUPPORTED_FILE_TYPE'
  | 'MISSING_STORED_FILE'
  | 'CORRUPTED_PDF'
  | 'ENCRYPTED_PDF'
  | 'NO_EXTRACTABLE_TEXT_OCR_REQUIRED'
  | 'CORRUPTED_DOCX'
  | 'INVALID_DOCX_CONTAINER'
  | 'EMPTY_DOCUMENT'
  | 'EXTRACTION_TIMEOUT'
  | 'MAX_PAGES_EXCEEDED'
  | 'STORAGE_READ_FAILED'
  | 'PERSISTENCE_FAILED'
  | 'PARSER_ERROR';

export class ExtractionError extends AppError {
  public readonly reason: ExtractionFailureReason;
  public readonly warnings: string[];

  constructor(params: {
    reason: ExtractionFailureReason;
    message: string;
    statusCode?: number;
    code?: ErrorCode;
    warnings?: string[];
    isOperational?: boolean;
  }) {
    super({
      message: params.message,
      statusCode: params.statusCode ?? 422,
      code: params.code ?? ErrorCode.VALIDATION_ERROR,
      isOperational: params.isOperational ?? true,
    });
    this.reason = params.reason;
    this.warnings = params.warnings ?? [];
  }
}
