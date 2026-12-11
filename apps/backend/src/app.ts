import { API_PREFIX } from '@lensvault/shared';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import {
  apiRateLimiter,
  attachRequestId,
  errorHandler,
  notFoundHandler,
  requestLogger,
} from './common/middlewares/index.js';
import { corsOptions } from './config/cors.js';
import { env } from './config/env.js';
import { healthRouter } from './modules/health/health.routes.js';
import { createV1Router, type V1RouterOptions } from './routes/index.js';

export interface CreateAppOptions {
  v1?: V1RouterOptions;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY === 0 ? false : env.TRUST_PROXY);

  app.use(attachRequestId);
  app.use(requestLogger);

  app.use(
    helmet({
      // API responses are consumed cross-origin by the Vercel frontend via CORS.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cors(corsOptions));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // Mount liveness/readiness probes before global rate limiting so orchestrators never receive 429s.
  app.use(`${API_PREFIX}/health`, healthRouter);
  app.use(API_PREFIX, apiRateLimiter);
  app.use(API_PREFIX, createV1Router(options.v1));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
