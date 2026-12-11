import type { AuthenticatedUser, LoginRequest, SignupRequest } from '@lensvault/shared';
import { ConflictError, ForbiddenError, UnauthorizedError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import type { UserDocument } from '../users/user.model.js';
import { userRepository } from '../users/user.repository.js';
import { GENERIC_INVALID_CREDENTIALS_MESSAGE } from './auth.constants.js';
import type { AuthSessionResult, SessionRequestMetadata } from './auth.types.js';
import {
  generateTokenId,
  hashPassword,
  hashToken,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  toSafeUser,
  verifyPassword,
  verifyRefreshToken,
} from './auth.utils.js';
import { refreshSessionRepository } from './refresh-session.repository.js';

const DUMMY_PASSWORD_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8u1q7o9kZ4l3V1R8J3t1F9w8yG8W2e';

export class AuthService {
  private async issueSession(
    user: UserDocument,
    meta: SessionRequestMetadata,
    existingFamilyId?: string,
  ): Promise<AuthSessionResult> {
    const userId = user._id.toString();
    const jti = generateTokenId();
    const familyId = existingFamilyId ?? generateTokenId();
    const expiresAt = new Date(Date.now() + parseDurationToMs(env.REFRESH_TOKEN_EXPIRY));

    const [accessToken, refreshToken] = await Promise.all([
      signAccessToken(userId, user.email),
      signRefreshToken(userId, jti, familyId),
    ]);

    await refreshSessionRepository.create({
      userId,
      tokenHash: hashToken(refreshToken),
      jti,
      familyId,
      expiresAt,
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    });

    return {
      user: toSafeUser(user),
      accessToken,
      refreshToken,
    };
  }

  async signup(input: SignupRequest, meta: SessionRequestMetadata): Promise<AuthSessionResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await userRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await hashPassword(input.password);
    const createdUser = await userRepository.create({
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
      avatar: input.avatar ?? null,
      isActive: true,
    });

    return this.issueSession(createdUser, meta);
  }

  async login(input: LoginRequest, meta: SessionRequestMetadata): Promise<AuthSessionResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const userRecord = await userRepository.findByEmailWithPasswordHash(normalizedEmail);

    if (!userRecord) {
      await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
      throw new UnauthorizedError(GENERIC_INVALID_CREDENTIALS_MESSAGE);
    }

    const passwordMatches = await verifyPassword(input.password, userRecord.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedError(GENERIC_INVALID_CREDENTIALS_MESSAGE);
    }

    if (!userRecord.isActive) {
      throw new ForbiddenError('Account is inactive');
    }

    const updatedUser = await userRepository.updateLastLoginAt(String(userRecord._id), new Date());
    if (!updatedUser) {
      throw new UnauthorizedError(GENERIC_INVALID_CREDENTIALS_MESSAGE);
    }

    return this.issueSession(updatedUser, meta);
  }

  async getCurrentUser(userId: string): Promise<AuthenticatedUser> {
    const user = await userRepository.findById(userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedError('Authenticated user not found or inactive');
    }

    return toSafeUser(user);
  }

  async refreshSession(
    rawRefreshToken: string | undefined,
    meta: SessionRequestMetadata,
  ): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedError('Refresh token is missing');
    }

    const claims = await verifyRefreshToken(rawRefreshToken);
    const tokenHash = hashToken(rawRefreshToken);
    const existingSession = await refreshSessionRepository.findByJti(claims.jti);

    if (
      !existingSession ||
      existingSession.tokenHash !== tokenHash ||
      existingSession.revokedAt !== null
    ) {
      await refreshSessionRepository.revokeFamily(claims.familyId, 'reuse_detected');
      logger.warn(
        { userId: claims.sub, familyId: claims.familyId },
        'Refresh token reuse or invalidation detected; revoked session family',
      );
      throw new UnauthorizedError('Refresh session is invalid or has been revoked');
    }

    if (existingSession.expiresAt.getTime() <= Date.now()) {
      await refreshSessionRepository.revokeByJti(existingSession.jti, 'expired');
      throw new UnauthorizedError('Refresh session has expired');
    }

    const user = await userRepository.findById(existingSession.userId);
    if (!user || !user.isActive) {
      await refreshSessionRepository.revokeFamily(existingSession.familyId, 'logout');
      throw new UnauthorizedError('User account is unavailable');
    }

    const nextJti = generateTokenId();
    const rotated = await refreshSessionRepository.markRotatedAtomically(
      existingSession._id,
      nextJti,
    );

    if (!rotated) {
      await refreshSessionRepository.revokeFamily(existingSession.familyId, 'reuse_detected');
      logger.warn(
        { userId: user._id.toString(), familyId: existingSession.familyId },
        'Concurrent refresh token reuse detected; revoked session family',
      );
      throw new UnauthorizedError('Refresh session is invalid or has been revoked');
    }

    const userId = user._id.toString();
    const expiresAt = new Date(Date.now() + parseDurationToMs(env.REFRESH_TOKEN_EXPIRY));
    const [accessToken, refreshToken] = await Promise.all([
      signAccessToken(userId, user.email),
      signRefreshToken(userId, nextJti, existingSession.familyId),
    ]);

    await refreshSessionRepository.create({
      userId,
      tokenHash: hashToken(refreshToken),
      jti: nextJti,
      familyId: existingSession.familyId,
      expiresAt,
      userAgent: meta.userAgent,
      ipAddress: meta.ipAddress,
    });

    // Guard against a concurrent refresh race revoking the family between rotation and insert.
    const familyCompromised = await refreshSessionRepository.hasReuseDetectedInFamily(
      existingSession.familyId,
    );
    if (familyCompromised) {
      await refreshSessionRepository.revokeByJti(nextJti, 'reuse_detected');
      throw new UnauthorizedError('Refresh session is invalid or has been revoked');
    }

    return {
      user: toSafeUser(user),
      accessToken,
      refreshToken,
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    const tokenHash = hashToken(rawRefreshToken);
    const session = await refreshSessionRepository.findByTokenHash(tokenHash);
    if (session && session.revokedAt === null) {
      await refreshSessionRepository.revokeByJti(session.jti, 'logout');
    }
  }

  async logoutAll(userId: string): Promise<void> {
    await refreshSessionRepository.revokeAllForUser(userId, 'logout_all');
  }
}

export const authService = new AuthService();
