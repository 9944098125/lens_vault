export const APP_NAME = 'LensVault' as const;

export const API_VERSION = 'v1' as const;
export const API_PREFIX = `/api/${API_VERSION}` as const;

export const DEFAULT_MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MiB

export const DEFAULT_EMBEDDING_DIMENSIONS = 1536 as const;
export const DEFAULT_AI_CHAT_MODEL = 'openai/gpt-4o-mini' as const;
export const DEFAULT_AI_EMBEDDING_MODEL = 'openai/text-embedding-3-small' as const;

export const ALLOWED_UPLOAD_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const ALLOWED_UPLOAD_EXTENSIONS = ['.pdf', '.docx'] as const;

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  ...ALLOWED_UPLOAD_MIME_TYPES,
  'text/plain',
  'text/markdown',
] as const;

export const ALLOWED_DOCUMENT_EXTENSIONS = [...ALLOWED_UPLOAD_EXTENSIONS, '.txt', '.md'] as const;

export const DEFAULT_PAGINATION_PAGE = 1;
export const DEFAULT_PAGINATION_LIMIT = 20;
export const MAX_PAGINATION_LIMIT = 100;

export const DEFAULT_CHUNK_TARGET_TOKENS = 800;
export const DEFAULT_CHUNK_MAX_TOKENS = 1000;
export const DEFAULT_CHUNK_OVERLAP_TOKENS = 120;

export const DEFAULT_EMBEDDING_BATCH_SIZE = 32;
export const DEFAULT_EMBEDDING_MAX_RETRIES = 3;
export const DEFAULT_EMBEDDING_RETRY_BASE_DELAY_MS = 500;
export const DEFAULT_EMBEDDING_REQUEST_TIMEOUT_MS = 30_000;
export const DEFAULT_EMBEDDING_MAX_CONCURRENCY = 2;

export const DEFAULT_RETRIEVAL_TOP_K = 8;
export const MAX_RETRIEVAL_TOP_K = 20;
export const DEFAULT_RETRIEVAL_CANDIDATE_LIMIT = 30;
export const MAX_RETRIEVAL_CANDIDATE_LIMIT = 100;
export const DEFAULT_RETRIEVAL_MIN_SCORE = 0;
export const DEFAULT_RETRIEVAL_MAX_CONTEXT_CHARS = 24_000;
export const MAX_RETRIEVAL_DOCUMENT_IDS = 20;
export const MAX_RETRIEVAL_QUERY_LENGTH = 2000;

export const MAX_QA_QUESTION_LENGTH = 2000;
export const DEFAULT_QA_MAX_CONTEXT_TOKENS = 4000;
export const DEFAULT_QA_MAX_OUTPUT_TOKENS = 1000;
export const DEFAULT_QA_TEMPERATURE = 0.1;
export const DEFAULT_QA_REQUEST_TIMEOUT_MS = 30_000;
export const DEFAULT_QA_MIN_RETRIEVAL_SCORE = 0.25;

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
