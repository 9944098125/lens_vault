import { ErrorCode, type ApiErrorResponse, type HealthCheckData } from '@lensvault/shared';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import { SERVICE_NAME, SERVICE_VERSION } from '../../common/constants/index.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { env } from '../../config/env.js';
import { getDatabaseStatus } from '../../integrations/database/connection.js';

export function getHealth(_req: Request, res: Response): void {
  const dbStatus = getDatabaseStatus();
  const payload: HealthCheckData = {
    status: dbStatus === 'connected' ? 'ok' : 'degraded',
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    database: {
      status: dbStatus,
    },
  };

  sendSuccess(res, payload);
}

export function getLiveness(_req: Request, res: Response): void {
  sendSuccess(res, {
    status: 'alive',
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
}

export async function getReadiness(req: Request, res: Response): Promise<void> {
  const dbStatus = getDatabaseStatus();
  let databaseReady = false;

  if (dbStatus === 'connected' && mongoose.connection.db) {
    try {
      await mongoose.connection.db.admin().ping();
      databaseReady = true;
    } catch {
      databaseReady = false;
    }
  }

  let storageReady = true;
  if (env.STORAGE_PROVIDER === 'local') {
    const uploadRoot = path.resolve(env.UPLOAD_DIR);
    try {
      await fs.mkdir(uploadRoot, { recursive: true, mode: 0o700 });
      await fs.access(uploadRoot, fsConstants.R_OK | fsConstants.W_OK);
      storageReady = true;
    } catch {
      storageReady = false;
    }
  }

  const aiConfigured =
    env.AI_API_KEY.trim().length > 0 && !env.AI_API_KEY.startsWith('replace-with-');
  const ready = databaseReady && storageReady;

  if (!ready) {
    const errorPayload: ApiErrorResponse = {
      success: false,
      error: {
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'Service dependencies are not ready',
        details: [
          {
            field: 'database',
            message: databaseReady ? 'ok' : `Database not ready (${dbStatus})`,
          },
          {
            field: 'storage',
            message: storageReady ? 'ok' : 'Local upload storage is not accessible',
          },
        ],
        ...(req.requestId ? { requestId: req.requestId } : {}),
      },
    };
    res.status(503).json(errorPayload);
    return;
  }

  sendSuccess(res, {
    status: 'ready',
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    timestamp: new Date().toISOString(),
    checks: {
      database: 'ok',
      storage: 'ok',
      aiProviderConfigured: aiConfigured,
    },
  });
}
