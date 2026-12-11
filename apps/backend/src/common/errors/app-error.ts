import { ErrorCode, SharedAppError, type ApiErrorDetail } from '@lensvault/shared';

export class AppError extends SharedAppError {
  constructor(params: {
    message: string;
    statusCode: number;
    code: ErrorCode;
    details?: ApiErrorDetail[];
    isOperational?: boolean;
  }) {
    super(params);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details?: ApiErrorDetail[]) {
    super({
      message,
      statusCode: 400,
      code: ErrorCode.BAD_REQUEST,
      details,
    });
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: ApiErrorDetail[]) {
    super({
      message,
      statusCode: 422,
      code: ErrorCode.VALIDATION_ERROR,
      details,
    });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super({
      message,
      statusCode: 401,
      code: ErrorCode.UNAUTHORIZED,
    });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to access this resource') {
    super({
      message,
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
    });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super({
      message,
      statusCode: 404,
      code: ErrorCode.NOT_FOUND,
    });
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', details?: ApiErrorDetail[]) {
    super({
      message,
      statusCode: 409,
      code: ErrorCode.CONFLICT,
      details,
    });
  }
}

export class DatabaseError extends AppError {
  constructor(message = 'A database operation failed') {
    super({
      message,
      statusCode: 500,
      code: ErrorCode.DATABASE_ERROR,
      isOperational: false,
    });
  }
}

export class InternalServerError extends AppError {
  constructor(message = 'Internal server error') {
    super({
      message,
      statusCode: 500,
      code: ErrorCode.INTERNAL_ERROR,
      isOperational: false,
    });
  }
}
