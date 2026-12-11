import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/app-error.js';
import type { AuthenticatedUserContext } from '../types/index.js';
import { ACCESS_TOKEN_COOKIE_NAME } from '../../modules/auth/auth.constants.js';
import { verifyAccessToken } from '../../modules/auth/auth.utils.js';
import { userRepository } from '../../modules/users/user.repository.js';

function getAccessCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[ACCESS_TOKEN_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

async function resolveAuthenticatedUser(token: string): Promise<AuthenticatedUserContext> {
  const claims = await verifyAccessToken(token);
  const user = await userRepository.findById(claims.sub);

  if (!user || !user.isActive) {
    throw new UnauthorizedError('Authenticated user not found or inactive');
  }

  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
  };
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = getAccessCookie(req);
    if (!token) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    const userContext = await resolveAuthenticatedUser(token);
    req.user = userContext;
    req.authUser = {
      userId: userContext.id,
      email: userContext.email,
      name: userContext.name,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export async function optionalAuthenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const token = getAccessCookie(req);
  if (!token) {
    next();
    return;
  }

  try {
    const userContext = await resolveAuthenticatedUser(token);
    req.user = userContext;
    req.authUser = {
      userId: userContext.id,
      email: userContext.email,
      name: userContext.name,
    };
  } catch {
    // Ignore invalid/expired token on optional auth routes without setting req.user.
  }

  next();
}

export function requireAuthenticatedUser(req: Request): AuthenticatedUserContext {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required');
  }
  return req.user;
}
