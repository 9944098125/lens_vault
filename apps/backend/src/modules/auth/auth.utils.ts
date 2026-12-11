import crypto from 'node:crypto';
import type { AuthenticatedUser } from '@lensvault/shared';
import bcrypt from 'bcryptjs';
import type { CookieOptions, Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';
import { UnauthorizedError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import type { UserDocument } from '../users/user.model.js';
import {
  ACCESS_TOKEN_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  JWT_AUDIENCE,
  JWT_ISSUER,
  REFRESH_TOKEN_COOKIE_NAME,
} from './auth.constants.js';
import type { AccessTokenClaims, RefreshTokenClaims } from './auth.types.js';

const UNIT_MS: Record<'s' | 'm' | 'h' | 'd', number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

const accessSecretKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const refreshSecretKey = new TextEncoder().encode(env.JWT_REFRESH_SECRET);

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)(s|m|h|d)$/.exec(duration.trim());
  if (!match || !match[1] || !match[2]) {
    throw new Error(`Invalid duration string: ${duration}`);
  }
  const value = Number.parseInt(match[1], 10);
  const unit = match[2] as 's' | 'm' | 'h' | 'd';
  return value * UNIT_MS[unit];
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, env.BCRYPT_SALT_ROUNDS);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string,
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateTokenId(): string {
  return crypto.randomUUID();
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export async function signAccessToken(userId: string, email: string): Promise<string> {
  return new SignJWT({ email, type: 'access' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(env.ACCESS_TOKEN_EXPIRY)
    .sign(accessSecretKey);
}

export async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
  try {
    const { payload } = await jwtVerify(token, accessSecretKey, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      payload.type !== 'access'
    ) {
      throw new UnauthorizedError('Invalid access token claims');
    }

    return {
      sub: payload.sub,
      email: payload.email,
      type: 'access',
    };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    throw new UnauthorizedError('Invalid or expired access token');
  }
}

export async function signRefreshToken(
  userId: string,
  jti: string,
  familyId: string,
): Promise<string> {
  return new SignJWT({ jti, familyId, type: 'refresh' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setJti(jti)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(env.REFRESH_TOKEN_EXPIRY)
    .sign(refreshSecretKey);
}

export async function verifyRefreshToken(token: string): Promise<RefreshTokenClaims> {
  try {
    const { payload } = await jwtVerify(token, refreshSecretKey, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      typeof payload.sub !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.familyId !== 'string' ||
      payload.type !== 'refresh'
    ) {
      throw new UnauthorizedError('Invalid refresh token claims');
    }

    return {
      sub: payload.sub,
      jti: payload.jti,
      familyId: payload.familyId,
      type: 'refresh',
    };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    throw new UnauthorizedError('Invalid or expired refresh token');
  }
}

export function toSafeUser(user: UserDocument): AuthenticatedUser {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    avatar: user.avatar ?? null,
    isEmailVerified: user.isEmailVerified,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function getBaseCookieOptions(): Pick<CookieOptions, 'secure' | 'sameSite'> {
  return {
    secure: env.NODE_ENV === 'production',
    sameSite: env.COOKIE_SAME_SITE,
  };
}

export function getAccessCookieOptions(): CookieOptions {
  return {
    ...getBaseCookieOptions(),
    httpOnly: true,
    path: '/api/v1',
    maxAge: parseDurationToMs(env.ACCESS_TOKEN_EXPIRY),
  };
}

export function getRefreshCookieOptions(): CookieOptions {
  return {
    ...getBaseCookieOptions(),
    httpOnly: true,
    path: '/api/v1/auth',
    maxAge: parseDurationToMs(env.REFRESH_TOKEN_EXPIRY),
  };
}

export function getCsrfCookieOptions(): CookieOptions {
  return {
    ...getBaseCookieOptions(),
    httpOnly: false,
    path: '/',
    maxAge: parseDurationToMs(env.REFRESH_TOKEN_EXPIRY),
  };
}

export function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
): string {
  const csrfToken = generateCsrfToken();
  res.cookie(ACCESS_TOKEN_COOKIE_NAME, tokens.accessToken, getAccessCookieOptions());
  res.cookie(REFRESH_TOKEN_COOKIE_NAME, tokens.refreshToken, getRefreshCookieOptions());
  res.cookie(CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions());
  return csrfToken;
}

export function clearAuthCookies(res: Response): void {
  const base = getBaseCookieOptions();
  res.clearCookie(ACCESS_TOKEN_COOKIE_NAME, { ...base, httpOnly: true, path: '/api/v1' });
  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, { ...base, httpOnly: true, path: '/api/v1/auth' });
  res.clearCookie(CSRF_COOKIE_NAME, { ...base, httpOnly: false, path: '/' });
}
