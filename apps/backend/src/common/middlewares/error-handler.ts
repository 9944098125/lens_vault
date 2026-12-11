import { ErrorCode, type ApiErrorResponse } from '@lensvault/shared';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError, BadRequestError, ConflictError, DatabaseError } from '../errors/app-error.js';

function isMongoDuplicateKeyError(
  err: unknown,
): err is { code: number; keyPattern?: Record<string, unknown> } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

function isMongoOrMongooseError(err: unknown): boolean {
  if (err instanceof mongoose.Error) {
    return true;
  }
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    typeof (err as { name: unknown }).name === 'string' &&
    ((err as { name: string }).name.startsWith('Mongo') ||
      (err as { name: string }).name === 'MongooseError')
  );
}

function getBodyParserHttpError(err: unknown): AppError | null {
  if (typeof err !== 'object' || err === null) {
    return null;
  }

  const record = err as { status?: unknown; statusCode?: unknown; type?: unknown };
  const status = typeof record.status === 'number' ? record.status : record.statusCode;
  const type = typeof record.type === 'string' ? record.type : '';

  if (type === 'entity.too.large' || status === 413) {
    return new AppError({
      message: 'Request payload exceeds maximum allowed size',
      statusCode: 413,
      code: ErrorCode.PAYLOAD_TOO_LARGE,
    });
  }

  if (type === 'encoding.unsupported' || type === 'charset.unsupported' || status === 415) {
    return new AppError({
      message: 'Unsupported request content encoding or media type',
      statusCode: 415,
      code: ErrorCode.UNSUPPORTED_MEDIA_TYPE,
    });
  }

  if (type === 'entity.parse.failed' || (err instanceof SyntaxError && status === 400)) {
    return new BadRequestError('Malformed JSON request body');
  }

  return null;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) {
    return;
  }

  const requestId = req.requestId;

  if (err instanceof AppError) {
    if (!err.isOperational || err.statusCode >= 500) {
      logger.error(
        { code: err.code, statusCode: err.statusCode, requestId, message: err.message },
        'Server or non-operational application error',
      );
    } else {
      logger.warn({ code: err.code, statusCode: err.statusCode, requestId }, err.message);
    }

    const baseJson = err.toJSON(requestId);
    const maskedPayload: ApiErrorResponse = {
      success: false,
      error:
        !err.isOperational && env.NODE_ENV === 'production'
          ? {
              ...baseJson,
              message: 'An unexpected error occurred',
            }
          : baseJson,
    };
    res.status(err.statusCode).json(maskedPayload);
    return;
  }

  const bodyParserError = getBodyParserHttpError(err);
  if (bodyParserError) {
    // Do not log raw err.body (may contain credentials or sensitive user input).
    logger.warn(
      { code: bodyParserError.code, statusCode: bodyParserError.statusCode, requestId },
      bodyParserError.message,
    );
    res.status(bodyParserError.statusCode).json({
      success: false,
      error: bodyParserError.toJSON(requestId),
    } satisfies ApiErrorResponse);
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
      code: issue.code,
    }));

    const payload: ApiErrorResponse = {
      success: false,
      error: {
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details,
        ...(requestId ? { requestId } : {}),
      },
    };
    res.status(422).json(payload);
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.entries(err.errors).map(([field, fieldErr]) => ({
      field,
      message: fieldErr.message,
    }));

    const payload: ApiErrorResponse = {
      success: false,
      error: {
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Database validation failed',
        details,
        ...(requestId ? { requestId } : {}),
      },
    };
    res.status(422).json(payload);
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    const mapped = new BadRequestError(`Invalid ${err.path} format`);
    res.status(mapped.statusCode).json({
      success: false,
      error: mapped.toJSON(requestId),
    } satisfies ApiErrorResponse);
    return;
  }

  if (isMongoDuplicateKeyError(err)) {
    const fields = err.keyPattern ? Object.keys(err.keyPattern) : [];
    const details = fields.map((field) => ({
      field,
      message: `${field} already exists`,
    }));
    const mapped = new ConflictError(
      'A resource with the same unique identifier already exists',
      details,
    );
    res.status(mapped.statusCode).json({
      success: false,
      error: mapped.toJSON(requestId),
    } satisfies ApiErrorResponse);
    return;
  }

  if (isMongoOrMongooseError(err)) {
    logger.error({ err, requestId }, 'Database error');
    const mapped = new DatabaseError();
    res.status(mapped.statusCode).json({
      success: false,
      error: mapped.toJSON(requestId),
    } satisfies ApiErrorResponse);
    return;
  }

  const unexpected = err instanceof Error ? err : new Error('Unknown error');
  logger.error({ err: unexpected, requestId }, 'Unhandled error');

  const payload: ApiErrorResponse = {
    success: false,
    error: {
      code: ErrorCode.INTERNAL_ERROR,
      message: env.NODE_ENV === 'production' ? 'An unexpected error occurred' : unexpected.message,
      ...(requestId ? { requestId } : {}),
    },
  };

  res.status(500).json(payload);
}
