export const SERVICE_NAME = 'lensvault-api' as const;
export const SERVICE_VERSION = '0.1.0' as const;

export const REQUEST_ID_HEADER = 'x-request-id' as const;

export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const RATE_LIMIT_MAX_REQUESTS = 200;

export const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
