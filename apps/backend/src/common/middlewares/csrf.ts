import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { env } from '../../config/env.js';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  REFRESH_TOKEN_COOKIE_NAME,
} from '../../modules/auth/auth.constants.js';
import { ForbiddenError } from '../errors/app-error.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_ORIGIN = new URL(env.CLIENT_URL).origin;

function safeCompareTokens(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function getCookieString(req: Request, name: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[name];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export interface CsrfProtectionOptions {
  requireDoubleSubmitWhenCookiePresent?: boolean;
}

export function csrfProtection(options: CsrfProtectionOptions = {}): RequestHandler {
  const requireDoubleSubmit = options.requireDoubleSubmitWhenCookiePresent ?? true;

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const origin = req.get('origin');
    if (origin) {
      if (origin !== ALLOWED_ORIGIN) {
        next(new ForbiddenError('Invalid request origin'));
        return;
      }
    } else {
      const referer = req.get('referer');
      if (referer) {
        try {
          if (new URL(referer).origin !== ALLOWED_ORIGIN) {
            next(new ForbiddenError('Invalid request referer'));
            return;
          }
        } catch {
          next(new ForbiddenError('Invalid request referer'));
          return;
        }
      }
    }

    if (requireDoubleSubmit) {
      const hasSessionCookie =
        Boolean(getCookieString(req, ACCESS_TOKEN_COOKIE_NAME)) ||
        Boolean(getCookieString(req, REFRESH_TOKEN_COOKIE_NAME));

      if (hasSessionCookie) {
        const csrfCookie = getCookieString(req, CSRF_COOKIE_NAME);
        const csrfHeader = req.get(CSRF_HEADER_NAME);

        if (!csrfCookie || !csrfHeader || !safeCompareTokens(csrfCookie, csrfHeader)) {
          next(new ForbiddenError('Invalid or missing CSRF token'));
          return;
        }
      }
    }

    next();
  };
}
