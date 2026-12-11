import { ErrorCode } from '@lensvault/shared';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError, BadRequestError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import { assertPreliminaryUploadMetadata } from './document-validation.js';

export interface DocumentUploadMiddlewareOptions {
  tempDir?: string;
  maxFileSizeBytes?: number;
}

export async function cleanupTempFile(filePath: string | undefined): Promise<void> {
  if (!filePath) return;
  await fs.rm(filePath, { force: true }).catch(() => undefined);
}

function mapUploadError(error: unknown, maxFileSizeBytes: number): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof multer.MulterError) {
    switch (error.code) {
      case 'LIMIT_FILE_SIZE':
        return new AppError({
          message: `Uploaded file exceeds the maximum allowed size of ${maxFileSizeBytes} bytes`,
          statusCode: 413,
          code: ErrorCode.PAYLOAD_TOO_LARGE,
        });
      case 'LIMIT_FILE_COUNT':
        return new BadRequestError('Only one file may be uploaded per request');
      case 'LIMIT_UNEXPECTED_FILE':
        return new BadRequestError('Unexpected upload field; expected multipart field "file"');
      default:
        return new BadRequestError('Invalid multipart upload payload');
    }
  }

  return new BadRequestError('Malformed multipart upload request');
}

export function createDocumentUploadMiddleware(
  options: DocumentUploadMiddlewareOptions = {},
): RequestHandler {
  const tempDir = path.resolve(options.tempDir ?? env.UPLOAD_TEMP_DIR);
  const maxFileSizeBytes = options.maxFileSizeBytes ?? env.MAX_FILE_SIZE;

  const storage = multer.diskStorage({
    destination: (_req, _file, callback) => {
      fs.mkdir(tempDir, { recursive: true, mode: 0o700 })
        .then(() => callback(null, tempDir))
        .catch((err: unknown) =>
          callback(err instanceof Error ? err : new Error('Failed to create temp directory'), ''),
        );
    },
    filename: (_req, file, callback) => {
      const ext = path
        .extname(file.originalname)
        .toLowerCase()
        .replace(/[^.a-z0-9]/g, '');
      callback(null, `${crypto.randomUUID()}${ext.slice(0, 10)}`);
    },
  });

  const upload = multer({
    storage,
    fileFilter: (_req, file, callback) => {
      try {
        assertPreliminaryUploadMetadata(file.originalname, file.mimetype);
        callback(null, true);
      } catch (error) {
        callback(error instanceof Error ? error : new BadRequestError('Unsupported file upload'));
      }
    },
    limits: {
      fileSize: maxFileSizeBytes,
      files: 1,
      fields: 10,
      parts: 12,
      fieldSize: 8192,
    },
  }).single('file');

  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error) {
        void cleanupTempFile(req.file?.path).finally(() => {
          next(mapUploadError(error, maxFileSizeBytes));
        });
        return;
      }

      res.once('close', () => {
        if (!res.writableEnded) {
          void cleanupTempFile(req.file?.path);
        }
      });

      next();
    });
  };
}
