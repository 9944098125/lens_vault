import type { AuthenticatedUser } from '@lensvault/shared';

export interface AccessTokenClaims {
  sub: string;
  email: string;
  type: 'access';
}

export interface RefreshTokenClaims {
  sub: string;
  jti: string;
  familyId: string;
  type: 'refresh';
}

export interface SessionRequestMetadata {
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface AuthSessionResult {
  user: AuthenticatedUser;
  accessToken: string;
  refreshToken: string;
}
