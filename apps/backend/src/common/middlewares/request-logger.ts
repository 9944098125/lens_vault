import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from '../../config/logger.js';
import { REQUEST_ID_HEADER } from '../constants/index.js';

const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const headerValue = req.header(REQUEST_ID_HEADER)?.trim();
  const requestId =
    headerValue && SAFE_REQUEST_ID_REGEX.test(headerValue) ? headerValue : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader(REQUEST_ID_HEADER, requestId);
  next();
}

export const requestLogger = pinoHttp({
  logger,
  genReqId: (req) => (req as Request).requestId ?? crypto.randomUUID(),
  customLogLevel: (_req, res, error) => {
    if (error || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
});
