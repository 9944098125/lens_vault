import { ErrorCode } from '@lensvault/shared';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  ConflictError,
  DatabaseError,
  ForbiddenError,
  InternalServerError,
  UnauthorizedError,
  ValidationError,
} from '../src/common/errors/app-error.js';
import { errorHandler } from '../src/common/middlewares/error-handler.js';

describe('API Health & Centralized Error Handling', () => {
  const app = createApp();

  it('GET /api/v1/health returns structured health status and security headers', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBeTruthy();
    expect(response.headers['x-content-type-options']).toBe('nosniff');

    expect(response.body.success).toBe(true);
    expect(response.body.data).toMatchObject({
      service: 'lensvault-api',
      version: '0.1.0',
      database: {
        status: expect.any(String),
      },
    });
  });

  it('returns 404 structured error for unknown routes', async () => {
    const response = await request(app).get('/api/v1/non-existent');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: ErrorCode.NOT_FOUND,
        message: expect.stringContaining('Route not found'),
      },
    });
  });

  it('maps custom AppError subclasses and Mongoose errors cleanly without leaking stack traces', async () => {
    const testApp = express();

    testApp.get('/validation', (_req, _res, next) =>
      next(new ValidationError('Invalid input', [{ field: 'email', message: 'Required' }])),
    );
    testApp.get('/unauthorized', (_req, _res, next) => next(new UnauthorizedError()));
    testApp.get('/forbidden', (_req, _res, next) => next(new ForbiddenError()));
    testApp.get('/conflict', (_req, _res, next) => next(new ConflictError('Duplicate email')));
    testApp.get('/database', (_req, _res, next) => next(new DatabaseError()));
    testApp.get('/internal', (_req, _res, next) => next(new InternalServerError()));
    testApp.get('/cast', (_req, _res, next) =>
      next(new mongoose.Error.CastError('ObjectId', 'bad-id', 'documentId')),
    );
    testApp.get('/dup', (_req, _res, next) => next({ code: 11000, keyPattern: { email: 1 } }));

    testApp.use(errorHandler);

    const validationRes = await request(testApp).get('/validation');
    expect(validationRes.status).toBe(422);
    expect(validationRes.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(validationRes.body.stack).toBeUndefined();

    const unauthRes = await request(testApp).get('/unauthorized');
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.error.code).toBe(ErrorCode.UNAUTHORIZED);

    const forbiddenRes = await request(testApp).get('/forbidden');
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.error.code).toBe(ErrorCode.FORBIDDEN);

    const conflictRes = await request(testApp).get('/conflict');
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe(ErrorCode.CONFLICT);

    const dbRes = await request(testApp).get('/database');
    expect(dbRes.status).toBe(500);
    expect(dbRes.body.error.code).toBe(ErrorCode.DATABASE_ERROR);

    const internalRes = await request(testApp).get('/internal');
    expect(internalRes.status).toBe(500);
    expect(internalRes.body.error.code).toBe(ErrorCode.INTERNAL_ERROR);

    const castRes = await request(testApp).get('/cast');
    expect(castRes.status).toBe(400);
    expect(castRes.body.error.code).toBe(ErrorCode.BAD_REQUEST);

    const dupRes = await request(testApp).get('/dup');
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe(ErrorCode.CONFLICT);
  });
});
