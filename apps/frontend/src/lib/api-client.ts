import { ErrorCode, type ApiErrorPayload, type ApiErrorResponse } from '@lensvault/shared';
import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { env } from './env';

const CSRF_COOKIE_NAME = 'lv_csrf_token';
const CSRF_HEADER_NAME = 'X-CSRF-Token';
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const AUTH_NO_REFRESH_PATHS = [
  '/auth/login',
  '/auth/signup',
  '/auth/refresh',
  '/auth/logout',
  '/auth/logout-all',
  '/auth/csrf',
];

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export class ClientApiError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: ApiErrorPayload['details'];
  public readonly requestId?: string;

  constructor(params: {
    message: string;
    statusCode: number;
    code?: ErrorCode;
    details?: ApiErrorPayload['details'];
    requestId?: string;
  }) {
    super(params.message);
    this.name = 'ClientApiError';
    this.statusCode = params.statusCode;
    this.code = params.code ?? ErrorCode.INTERNAL_ERROR;
    this.details = params.details;
    this.requestId = params.requestId;
  }
}

export function normalizeApiError(error: unknown): ClientApiError {
  if (error instanceof ClientApiError) {
    return error;
  }

  if (error instanceof AxiosError) {
    const statusCode = error.response?.status ?? 0;
    const data = error.response?.data as Partial<ApiErrorResponse> | undefined;
    if (data?.error) {
      return new ClientApiError({
        message: data.error.message,
        statusCode,
        code: data.error.code,
        details: data.error.details,
        requestId: data.error.requestId,
      });
    }

    return new ClientApiError({
      message: error.message || 'Network request failed',
      statusCode,
      code: statusCode === 0 ? ErrorCode.SERVICE_UNAVAILABLE : ErrorCode.INTERNAL_ERROR,
    });
  }

  if (error instanceof Error) {
    return new ClientApiError({
      message: error.message,
      statusCode: 500,
    });
  }

  return new ClientApiError({
    message: 'An unexpected error occurred',
    statusCode: 500,
  });
}

function readBrowserCookie(name: string): string | null {
  if (typeof document === 'undefined') {
    return null;
  }

  const prefix = `${encodeURIComponent(name)}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

function shouldSkipRefresh(url: string | undefined): boolean {
  if (!url) return false;
  return AUTH_NO_REFRESH_PATHS.some((path) => url.includes(path));
}

let inFlightRefresh: Promise<void> | null = null;
let onSessionExpiredCallback: (() => void) | null = null;
let cachedCsrfToken: string | null = null;
let inFlightCsrfFetch: Promise<string | null> | null = null;

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpiredCallback = handler;
}

export const apiClient = axios.create({
  baseURL: env.NEXT_PUBLIC_API_URL,
  withCredentials: true,
  timeout: 15_000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

async function resolveCsrfToken(): Promise<string | null> {
  const cookieToken = readBrowserCookie(CSRF_COOKIE_NAME);
  if (cookieToken) {
    cachedCsrfToken = cookieToken;
    return cookieToken;
  }

  if (cachedCsrfToken) {
    return cachedCsrfToken;
  }

  if (typeof window === 'undefined') {
    return null;
  }

  if (!inFlightCsrfFetch) {
    inFlightCsrfFetch = apiClient
      .get<{ success: boolean; data?: { csrfToken?: string } }>('/auth/csrf')
      .then((res) => {
        const token = res.data?.data?.csrfToken ?? readBrowserCookie(CSRF_COOKIE_NAME);
        if (token) {
          cachedCsrfToken = token;
        }
        return token ?? null;
      })
      .catch(() => null)
      .finally(() => {
        inFlightCsrfFetch = null;
      });
  }

  return inFlightCsrfFetch;
}

apiClient.interceptors.request.use(async (config) => {
  const method = (config.method ?? 'GET').toUpperCase();
  if (STATE_CHANGING_METHODS.has(method) && !config.url?.includes('/auth/csrf')) {
    const csrfToken = await resolveCsrfToken();
    if (csrfToken) {
      config.headers.set(CSRF_HEADER_NAME, csrfToken);
    }
  }
  return config;
});

async function refreshAccessSession(): Promise<void> {
  if (!inFlightRefresh) {
    inFlightRefresh = apiClient
      .post('/auth/refresh')
      .then(() => undefined)
      .finally(() => {
        inFlightRefresh = null;
      });
  }
  return inFlightRefresh;
}

apiClient.interceptors.response.use(
  (response) => {
    const reqUrl = response.config.url;
    if (reqUrl && shouldSkipRefresh(reqUrl) && !reqUrl.includes('/auth/csrf')) {
      // Auth session mutations rotate or clear lv_csrf_token on the API origin; clear cached fallback.
      cachedCsrfToken = null;
    }
    return response;
  },
  async (error: unknown) => {
    if (!(error instanceof AxiosError)) {
      return Promise.reject(normalizeApiError(error));
    }

    const originalRequest = error.config as RetryableRequestConfig | undefined;
    const status = error.response?.status;

    if (status === 403) {
      cachedCsrfToken = null;
    }

    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !shouldSkipRefresh(originalRequest.url)
    ) {
      originalRequest._retry = true;
      try {
        await refreshAccessSession();
        return await apiClient(originalRequest);
      } catch (refreshError) {
        onSessionExpiredCallback?.();
        return Promise.reject(normalizeApiError(refreshError));
      }
    }

    return Promise.reject(normalizeApiError(error));
  },
);
