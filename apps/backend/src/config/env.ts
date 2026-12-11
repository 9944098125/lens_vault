import {
  DEFAULT_CHUNK_MAX_TOKENS,
  DEFAULT_CHUNK_OVERLAP_TOKENS,
  DEFAULT_CHUNK_TARGET_TOKENS,
  DEFAULT_EMBEDDING_BATCH_SIZE,
  DEFAULT_EMBEDDING_DIMENSIONS,
  DEFAULT_EMBEDDING_MAX_CONCURRENCY,
  DEFAULT_EMBEDDING_MAX_RETRIES,
  DEFAULT_EMBEDDING_REQUEST_TIMEOUT_MS,
  DEFAULT_EMBEDDING_RETRY_BASE_DELAY_MS,
  DEFAULT_QA_MAX_CONTEXT_TOKENS,
  DEFAULT_QA_MAX_OUTPUT_TOKENS,
  DEFAULT_QA_MIN_RETRIEVAL_SCORE,
  DEFAULT_QA_REQUEST_TIMEOUT_MS,
  DEFAULT_QA_TEMPERATURE,
  DEFAULT_RETRIEVAL_CANDIDATE_LIMIT,
  DEFAULT_RETRIEVAL_MAX_CONTEXT_CHARS,
  DEFAULT_RETRIEVAL_MIN_SCORE,
  DEFAULT_RETRIEVAL_TOP_K,
  MAX_RETRIEVAL_CANDIDATE_LIMIT,
  MAX_RETRIEVAL_TOP_K,
} from '@lensvault/shared';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

if (process.env.NODE_ENV !== 'test') {
  const packageEnvPath = path.resolve(import.meta.dirname, '../../.env');
  const cwdEnvPath = path.resolve(process.cwd(), '.env');
  const envPath = fs.existsSync(packageEnvPath) ? packageEnvPath : cwdEnvPath;
  dotenv.config({ path: envPath });
}

const OPENROUTER_DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const DURATION_REGEX = /^\d+(s|m|h|d)$/;
const PLACEHOLDER_SECRET_PREFIX = 'replace-with-';

function emptyToUndefined(value: string | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5050),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CLIENT_URL: z.url().default('https://lens-vault-tau.vercel.app'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(1),
  MONGODB_URI: z.string().trim().min(1, 'MONGODB_URI (or MONGO_URI) is required'),
  JWT_ACCESS_SECRET: z
    .string()
    .trim()
    .min(32, 'JWT_ACCESS_SECRET (or SECRET_TOKEN) must be at least 32 characters'),
  JWT_REFRESH_SECRET: z
    .string()
    .trim()
    .min(32, 'JWT_REFRESH_SECRET (or SECRET_TOKEN) must be at least 32 characters'),
  ACCESS_TOKEN_EXPIRY: z
    .string()
    .trim()
    .regex(DURATION_REGEX, 'ACCESS_TOKEN_EXPIRY must be a duration like 15m, 1h, or 7d')
    .default('15m'),
  REFRESH_TOKEN_EXPIRY: z
    .string()
    .trim()
    .regex(DURATION_REGEX, 'REFRESH_TOKEN_EXPIRY must be a duration like 15m, 1h, or 7d')
    .default('7d'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  AI_API_KEY: z.string().trim().min(1, 'AI_API_KEY (or OPENAI_API_KEY) is required'),
  AI_BASE_URL: z.url().optional(),
  AI_CHAT_MODEL: z.string().trim().min(1).optional(),
  AI_EMBEDDING_MODEL: z.string().trim().min(1).optional(),
  EMBEDDING_DIMENSIONS: z.coerce
    .number()
    .int()
    .min(64)
    .max(8192)
    .default(DEFAULT_EMBEDDING_DIMENSIONS),
  EMBEDDING_BATCH_SIZE: z.coerce
    .number()
    .int()
    .min(1)
    .max(256)
    .default(DEFAULT_EMBEDDING_BATCH_SIZE),
  EMBEDDING_MAX_RETRIES: z.coerce
    .number()
    .int()
    .min(0)
    .max(10)
    .default(DEFAULT_EMBEDDING_MAX_RETRIES),
  EMBEDDING_RETRY_BASE_DELAY_MS: z.coerce
    .number()
    .int()
    .min(50)
    .max(30_000)
    .default(DEFAULT_EMBEDDING_RETRY_BASE_DELAY_MS),
  EMBEDDING_REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(120_000)
    .default(DEFAULT_EMBEDDING_REQUEST_TIMEOUT_MS),
  EMBEDDING_MAX_CONCURRENCY: z.coerce
    .number()
    .int()
    .min(1)
    .max(16)
    .default(DEFAULT_EMBEDDING_MAX_CONCURRENCY),
  STORAGE_PROVIDER: z.enum(['local']).default('local'),
  UPLOAD_DIR: z.string().trim().min(1).default('./uploads'),
  UPLOAD_TEMP_DIR: z.string().trim().min(1).optional(),
  MAX_FILE_SIZE: z.coerce.number().int().positive().default(10_485_760),
  EXTRACTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300_000).default(30_000),
  EXTRACTION_MAX_PAGES: z.coerce.number().int().min(1).max(5000).default(500),
  EXTRACTION_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  CHUNK_TARGET_TOKENS: z.coerce
    .number()
    .int()
    .min(64)
    .max(4000)
    .default(DEFAULT_CHUNK_TARGET_TOKENS),
  CHUNK_MAX_TOKENS: z.coerce.number().int().min(64).max(8000).default(DEFAULT_CHUNK_MAX_TOKENS),
  CHUNK_OVERLAP_TOKENS: z.coerce
    .number()
    .int()
    .min(0)
    .max(2000)
    .default(DEFAULT_CHUNK_OVERLAP_TOKENS),
  CHUNKING_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  RETRIEVAL_DEFAULT_TOP_K: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_RETRIEVAL_TOP_K)
    .default(DEFAULT_RETRIEVAL_TOP_K),
  RETRIEVAL_MAX_TOP_K: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_RETRIEVAL_TOP_K)
    .default(MAX_RETRIEVAL_TOP_K),
  RETRIEVAL_CANDIDATE_LIMIT: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_RETRIEVAL_CANDIDATE_LIMIT)
    .default(DEFAULT_RETRIEVAL_CANDIDATE_LIMIT),
  RETRIEVAL_MIN_SCORE: z.coerce.number().min(0).max(1).default(DEFAULT_RETRIEVAL_MIN_SCORE),
  RETRIEVAL_MAX_CONTEXT_CHARS: z.coerce
    .number()
    .int()
    .min(500)
    .max(100_000)
    .default(DEFAULT_RETRIEVAL_MAX_CONTEXT_CHARS),
  QA_MAX_CONTEXT_TOKENS: z.coerce
    .number()
    .int()
    .min(200)
    .max(32_000)
    .default(DEFAULT_QA_MAX_CONTEXT_TOKENS),
  QA_MAX_OUTPUT_TOKENS: z.coerce
    .number()
    .int()
    .min(100)
    .max(4096)
    .default(DEFAULT_QA_MAX_OUTPUT_TOKENS),
  QA_TEMPERATURE: z.coerce.number().min(0).max(1).default(DEFAULT_QA_TEMPERATURE),
  QA_REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(120_000)
    .default(DEFAULT_QA_REQUEST_TIMEOUT_MS),
  QA_MIN_RETRIEVAL_SCORE: z.coerce.number().min(0).max(1).default(DEFAULT_QA_MIN_RETRIEVAL_SCORE),
});

export type ServerEnv = z.infer<typeof envSchema> & {
  AI_BASE_URL?: string;
  AI_CHAT_MODEL: string;
  AI_EMBEDDING_MODEL: string;
  UPLOAD_TEMP_DIR: string;
};

export function loadEnv(rawEnv: Record<string, string | undefined> = process.env): ServerEnv {
  const apiKey =
    emptyToUndefined(rawEnv.AI_API_KEY) ??
    emptyToUndefined(rawEnv.OPENAI_API_KEY) ??
    emptyToUndefined(rawEnv.OPENROUTER_API_KEY);
  const explicitBaseUrl =
    emptyToUndefined(rawEnv.AI_BASE_URL) ?? emptyToUndefined(rawEnv.OPENAI_BASE_URL);
  const isOpenRouterKey =
    Boolean(emptyToUndefined(rawEnv.OPENROUTER_API_KEY)) ||
    Boolean(apiKey?.startsWith('sk-or-')) ||
    Boolean(explicitBaseUrl?.toLowerCase().includes('openrouter.ai'));

  const nodeEnv = emptyToUndefined(rawEnv.NODE_ENV) ?? 'development';
  const clientUrl = emptyToUndefined(rawEnv.CLIENT_URL) ?? 'https://lens-vault-tau.vercel.app';
  const explicitCookieSameSite = emptyToUndefined(rawEnv.COOKIE_SAME_SITE);
  // Cross-origin HTTPS deployments (e.g. Vercel -> Railway) require SameSite=None so browsers send auth cookies.
  const defaultCookieSameSite =
    nodeEnv === 'production' && clientUrl.startsWith('https://') ? 'none' : undefined;

  const normalizedEnv = {
    PORT: emptyToUndefined(rawEnv.PORT),
    NODE_ENV: nodeEnv,
    CLIENT_URL: clientUrl,
    TRUST_PROXY:
      emptyToUndefined(rawEnv.TRUST_PROXY) === 'false' ? '0' : emptyToUndefined(rawEnv.TRUST_PROXY),
    MONGODB_URI: emptyToUndefined(rawEnv.MONGODB_URI) ?? emptyToUndefined(rawEnv.MONGO_URI),
    JWT_ACCESS_SECRET:
      emptyToUndefined(rawEnv.JWT_ACCESS_SECRET) ?? emptyToUndefined(rawEnv.SECRET_TOKEN),
    JWT_REFRESH_SECRET:
      emptyToUndefined(rawEnv.JWT_REFRESH_SECRET) ?? emptyToUndefined(rawEnv.SECRET_TOKEN),
    ACCESS_TOKEN_EXPIRY: emptyToUndefined(rawEnv.ACCESS_TOKEN_EXPIRY),
    REFRESH_TOKEN_EXPIRY: emptyToUndefined(rawEnv.REFRESH_TOKEN_EXPIRY),
    COOKIE_SAME_SITE: explicitCookieSameSite ?? defaultCookieSameSite,
    BCRYPT_SALT_ROUNDS: emptyToUndefined(rawEnv.BCRYPT_SALT_ROUNDS),
    AI_API_KEY: apiKey,
    AI_BASE_URL: explicitBaseUrl ?? (isOpenRouterKey ? OPENROUTER_DEFAULT_BASE_URL : undefined),
    AI_CHAT_MODEL:
      emptyToUndefined(rawEnv.AI_CHAT_MODEL) ??
      (isOpenRouterKey ? 'openai/gpt-4o-mini' : 'gpt-4o-mini'),
    AI_EMBEDDING_MODEL:
      emptyToUndefined(rawEnv.AI_EMBEDDING_MODEL) ??
      (isOpenRouterKey ? 'openai/text-embedding-3-small' : 'text-embedding-3-small'),
    EMBEDDING_DIMENSIONS: emptyToUndefined(rawEnv.EMBEDDING_DIMENSIONS),
    EMBEDDING_BATCH_SIZE: emptyToUndefined(rawEnv.EMBEDDING_BATCH_SIZE),
    EMBEDDING_MAX_RETRIES: emptyToUndefined(rawEnv.EMBEDDING_MAX_RETRIES),
    EMBEDDING_RETRY_BASE_DELAY_MS: emptyToUndefined(rawEnv.EMBEDDING_RETRY_BASE_DELAY_MS),
    EMBEDDING_REQUEST_TIMEOUT_MS: emptyToUndefined(rawEnv.EMBEDDING_REQUEST_TIMEOUT_MS),
    EMBEDDING_MAX_CONCURRENCY: emptyToUndefined(rawEnv.EMBEDDING_MAX_CONCURRENCY),
    STORAGE_PROVIDER: emptyToUndefined(rawEnv.STORAGE_PROVIDER),
    UPLOAD_DIR: emptyToUndefined(rawEnv.UPLOAD_DIR),
    UPLOAD_TEMP_DIR: emptyToUndefined(rawEnv.UPLOAD_TEMP_DIR),
    MAX_FILE_SIZE: emptyToUndefined(rawEnv.MAX_FILE_SIZE),
    EXTRACTION_TIMEOUT_MS: emptyToUndefined(rawEnv.EXTRACTION_TIMEOUT_MS),
    EXTRACTION_MAX_PAGES: emptyToUndefined(rawEnv.EXTRACTION_MAX_PAGES),
    EXTRACTION_MAX_CONCURRENCY: emptyToUndefined(rawEnv.EXTRACTION_MAX_CONCURRENCY),
    CHUNK_TARGET_TOKENS: emptyToUndefined(rawEnv.CHUNK_TARGET_TOKENS),
    CHUNK_MAX_TOKENS: emptyToUndefined(rawEnv.CHUNK_MAX_TOKENS),
    CHUNK_OVERLAP_TOKENS: emptyToUndefined(rawEnv.CHUNK_OVERLAP_TOKENS),
    CHUNKING_MAX_CONCURRENCY: emptyToUndefined(rawEnv.CHUNKING_MAX_CONCURRENCY),
    RETRIEVAL_DEFAULT_TOP_K: emptyToUndefined(rawEnv.RETRIEVAL_DEFAULT_TOP_K),
    RETRIEVAL_MAX_TOP_K: emptyToUndefined(rawEnv.RETRIEVAL_MAX_TOP_K),
    RETRIEVAL_CANDIDATE_LIMIT: emptyToUndefined(rawEnv.RETRIEVAL_CANDIDATE_LIMIT),
    RETRIEVAL_MIN_SCORE: emptyToUndefined(rawEnv.RETRIEVAL_MIN_SCORE),
    RETRIEVAL_MAX_CONTEXT_CHARS: emptyToUndefined(rawEnv.RETRIEVAL_MAX_CONTEXT_CHARS),
    QA_MAX_CONTEXT_TOKENS: emptyToUndefined(rawEnv.QA_MAX_CONTEXT_TOKENS),
    QA_MAX_OUTPUT_TOKENS: emptyToUndefined(rawEnv.QA_MAX_OUTPUT_TOKENS),
    QA_TEMPERATURE: emptyToUndefined(rawEnv.QA_TEMPERATURE),
    QA_REQUEST_TIMEOUT_MS: emptyToUndefined(rawEnv.QA_REQUEST_TIMEOUT_MS),
    QA_MIN_RETRIEVAL_SCORE: emptyToUndefined(rawEnv.QA_MIN_RETRIEVAL_SCORE),
  };

  const parsed = envSchema
    .refine(
      (data) =>
        data.NODE_ENV !== 'production' || data.JWT_ACCESS_SECRET !== data.JWT_REFRESH_SECRET,
      {
        message: 'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct in production',
        path: ['JWT_REFRESH_SECRET'],
      },
    )
    .refine(
      (data) =>
        data.NODE_ENV !== 'production' ||
        (!data.JWT_ACCESS_SECRET.startsWith(PLACEHOLDER_SECRET_PREFIX) &&
          !data.JWT_REFRESH_SECRET.startsWith(PLACEHOLDER_SECRET_PREFIX) &&
          !data.AI_API_KEY.startsWith(PLACEHOLDER_SECRET_PREFIX)),
      {
        message: 'Placeholder secrets are not allowed in production',
        path: ['NODE_ENV'],
      },
    )
    .refine(
      (data) =>
        data.NODE_ENV !== 'production' ||
        data.COOKIE_SAME_SITE !== 'none' ||
        data.CLIENT_URL.startsWith('https://'),
      {
        message: 'COOKIE_SAME_SITE=none requires an https:// CLIENT_URL in production',
        path: ['COOKIE_SAME_SITE'],
      },
    )
    .refine((data) => data.CHUNK_MAX_TOKENS >= data.CHUNK_TARGET_TOKENS, {
      message: 'CHUNK_MAX_TOKENS must be greater than or equal to CHUNK_TARGET_TOKENS',
      path: ['CHUNK_MAX_TOKENS'],
    })
    .refine((data) => data.CHUNK_OVERLAP_TOKENS < data.CHUNK_TARGET_TOKENS, {
      message: 'CHUNK_OVERLAP_TOKENS must be strictly less than CHUNK_TARGET_TOKENS',
      path: ['CHUNK_OVERLAP_TOKENS'],
    })
    .refine((data) => data.RETRIEVAL_DEFAULT_TOP_K <= data.RETRIEVAL_MAX_TOP_K, {
      message: 'RETRIEVAL_DEFAULT_TOP_K must be less than or equal to RETRIEVAL_MAX_TOP_K',
      path: ['RETRIEVAL_DEFAULT_TOP_K'],
    })
    .refine((data) => data.RETRIEVAL_CANDIDATE_LIMIT >= data.RETRIEVAL_MAX_TOP_K, {
      message: 'RETRIEVAL_CANDIDATE_LIMIT must be greater than or equal to RETRIEVAL_MAX_TOP_K',
      path: ['RETRIEVAL_CANDIDATE_LIMIT'],
    })
    .safeParse(normalizedEnv);

  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment configuration: ${formatted}`);
  }

  return {
    ...parsed.data,
    AI_CHAT_MODEL: parsed.data.AI_CHAT_MODEL ?? 'gpt-4o-mini',
    AI_EMBEDDING_MODEL: parsed.data.AI_EMBEDDING_MODEL ?? 'text-embedding-3-small',
    UPLOAD_TEMP_DIR: parsed.data.UPLOAD_TEMP_DIR ?? path.join(parsed.data.UPLOAD_DIR, '.tmp'),
  };
}

export const env = loadEnv();
