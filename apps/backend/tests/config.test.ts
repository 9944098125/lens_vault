import { describe, expect, it } from 'vitest';
import { ATLAS_VECTOR_SEARCH_CONFIG } from '../src/config/database.js';
import { loadEnv } from '../src/config/env.js';
import {
  disconnectDatabase,
  getDatabaseStatus,
  initializeDatabase,
} from '../src/integrations/database/connection.js';

describe('Configuration & MongoDB Connection', () => {
  it('fails fast with descriptive Zod errors when required env vars are missing or invalid', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'test',
        MONGODB_URI: '',
        JWT_ACCESS_SECRET: 'too-short',
        JWT_REFRESH_SECRET: 'too-short',
        AI_API_KEY: '',
      }),
    ).toThrow(/Invalid server environment configuration/);
  });

  it('parses valid env configuration with configurable embedding dimensions', () => {
    const parsed = loadEnv({
      NODE_ENV: 'test',
      PORT: '5050',
      CLIENT_URL: 'http://localhost:3000',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/lensvault_test',
      JWT_ACCESS_SECRET: 'access-secret-value-at-least-32-characters',
      JWT_REFRESH_SECRET: 'refresh-secret-value-at-least-32-characters',
      AI_API_KEY: 'sk-or-v1-test-placeholder',
      EMBEDDING_DIMENSIONS: '1536',
    });

    expect(parsed.PORT).toBe(5050);
    expect(parsed.EMBEDDING_DIMENSIONS).toBe(1536);
    expect(parsed.AI_BASE_URL).toBe('https://openrouter.ai/api/v1');
    expect(parsed.COOKIE_SAME_SITE).toBe('lax');

    const prodParsed = loadEnv({
      NODE_ENV: 'production',
      CLIENT_URL: 'https://lens-vault-tau.vercel.app',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/lensvault_prod',
      JWT_ACCESS_SECRET: 'access-secret-value-at-least-32-characters',
      JWT_REFRESH_SECRET: 'refresh-secret-value-at-least-32-characters',
      AI_API_KEY: 'sk-or-v1-test-placeholder',
    });
    expect(prodParsed.COOKIE_SAME_SITE).toBe('none');
  });

  it('defines Atlas Vector Search metadata with required tenant and version filter fields', () => {
    expect(ATLAS_VECTOR_SEARCH_CONFIG).toMatchObject({
      collectionName: 'document_chunks',
      indexName: 'document_chunks_vector_index',
      embeddingPath: 'embedding',
      similarity: 'cosine',
      dimensions: 1536,
      requiredFilterFields: ['ownerId', 'documentId', 'documentVersionId'],
    });
  });

  it('initializes and cleanly disconnects MongoDB connection', async () => {
    await expect(initializeDatabase('')).rejects.toThrow('MongoDB connection URI is required');

    await initializeDatabase('mongodb://127.0.0.1:27017/lensvault_test');
    expect(getDatabaseStatus()).toBe('connected');

    await disconnectDatabase();
    expect(getDatabaseStatus()).toBe('disconnected');
  });
});
