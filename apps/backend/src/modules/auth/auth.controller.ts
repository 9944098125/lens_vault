import type { AuthResponse, LoginRequest, LogoutResponse, SignupRequest } from '@lensvault/shared';
import type { Request, Response } from 'express';
import { requireAuthenticatedUser } from '../../common/middlewares/authenticate.js';
import { sendSuccess } from '../../common/utils/api-response.js';
import { CSRF_COOKIE_NAME, REFRESH_TOKEN_COOKIE_NAME } from './auth.constants.js';
import { authService } from './auth.service.js';
import type { SessionRequestMetadata } from './auth.types.js';
import {
  clearAuthCookies,
  generateCsrfToken,
  getCsrfCookieOptions,
  setAuthCookies,
} from './auth.utils.js';

function extractSessionMeta(req: Request): SessionRequestMetadata {
  return {
    userAgent: req.get('user-agent') ?? null,
    ipAddress: req.ip ?? null,
  };
}

function getCookieValue(req: Request, name: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[name];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export async function signupController(req: Request, res: Response): Promise<void> {
  const body = req.body as SignupRequest;
  const result = await authService.signup(body, extractSessionMeta(req));

  setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
  });

  sendSuccess<AuthResponse>(
    res,
    { user: result.user },
    { statusCode: 201, message: 'Account created successfully' },
  );
}

export async function loginController(req: Request, res: Response): Promise<void> {
  const body = req.body as LoginRequest;
  const result = await authService.login(body, extractSessionMeta(req));

  setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
  });

  sendSuccess<AuthResponse>(
    res,
    { user: result.user },
    { statusCode: 200, message: 'Signed in successfully' },
  );
}

export async function getMeController(req: Request, res: Response): Promise<void> {
  const authUser = requireAuthenticatedUser(req);
  const user = await authService.getCurrentUser(authUser.id);

  if (!getCookieValue(req, CSRF_COOKIE_NAME)) {
    res.cookie(CSRF_COOKIE_NAME, generateCsrfToken(), getCsrfCookieOptions());
  }

  sendSuccess<AuthResponse>(res, { user });
}

export async function refreshController(req: Request, res: Response): Promise<void> {
  const rawRefreshToken = getCookieValue(req, REFRESH_TOKEN_COOKIE_NAME);

  try {
    const result = await authService.refreshSession(rawRefreshToken, extractSessionMeta(req));
    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });

    sendSuccess<AuthResponse>(res, { user: result.user }, { message: 'Session refreshed' });
  } catch (error) {
    clearAuthCookies(res);
    throw error;
  }
}

export async function logoutController(req: Request, res: Response): Promise<void> {
  const rawRefreshToken = getCookieValue(req, REFRESH_TOKEN_COOKIE_NAME);
  await authService.logout(rawRefreshToken);
  clearAuthCookies(res);

  sendSuccess<LogoutResponse>(res, { loggedOut: true }, { message: 'Signed out successfully' });
}

export async function logoutAllController(req: Request, res: Response): Promise<void> {
  const authUser = requireAuthenticatedUser(req);
  await authService.logoutAll(authUser.id);
  clearAuthCookies(res);

  sendSuccess<LogoutResponse>(
    res,
    { loggedOut: true },
    { message: 'Signed out from all sessions' },
  );
}

export function csrfTokenController(req: Request, res: Response): void {
  const existing = getCookieValue(req, CSRF_COOKIE_NAME);
  const csrfToken = existing ?? generateCsrfToken();
  res.cookie(CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions());
  sendSuccess(res, { csrfToken });
}
