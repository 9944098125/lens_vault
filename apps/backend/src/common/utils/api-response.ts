import type { ApiSuccessResponse } from '@lensvault/shared';
import type { Response } from 'express';

export function sendSuccess<T>(
  res: Response,
  data: T,
  options?: {
    statusCode?: number;
    message?: string;
    meta?: Record<string, unknown>;
  },
): Response<ApiSuccessResponse<T>> {
  const statusCode = options?.statusCode ?? 200;
  const payload: ApiSuccessResponse<T> = {
    success: true,
    data,
    ...(options?.message ? { message: options.message } : {}),
    ...(options?.meta ? { meta: options.meta } : {}),
  };

  return res.status(statusCode).json(payload);
}
