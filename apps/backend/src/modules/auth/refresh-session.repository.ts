import { type IdInput, toObjectId } from '../../common/utils/object-id.js';
import {
  type RefreshSessionDocument,
  RefreshSessionModel,
  type SessionRevocationReason,
} from './refresh-session.model.js';

export interface CreateRefreshSessionInput {
  userId: IdInput;
  tokenHash: string;
  jti: string;
  familyId: string;
  expiresAt: Date;
  userAgent?: string | null;
  ipAddress?: string | null;
}

export class RefreshSessionRepository {
  async create(input: CreateRefreshSessionInput): Promise<RefreshSessionDocument> {
    return RefreshSessionModel.create({
      userId: toObjectId(input.userId, 'userId'),
      tokenHash: input.tokenHash,
      jti: input.jti,
      familyId: input.familyId,
      expiresAt: input.expiresAt,
      userAgent: input.userAgent ? input.userAgent.slice(0, 500) : null,
      ipAddress: input.ipAddress ? input.ipAddress.slice(0, 100) : null,
    });
  }

  async findByJti(jti: string): Promise<RefreshSessionDocument | null> {
    return RefreshSessionModel.findOne({ jti }).exec();
  }

  async findByTokenHash(tokenHash: string): Promise<RefreshSessionDocument | null> {
    return RefreshSessionModel.findOne({ tokenHash }).exec();
  }

  /**
   * Atomically marks an active session as rotated so concurrent refresh requests
   * with the same token cannot both succeed.
   */
  async markRotatedAtomically(
    sessionId: IdInput,
    replacedByJti: string,
  ): Promise<RefreshSessionDocument | null> {
    return RefreshSessionModel.findOneAndUpdate(
      {
        _id: toObjectId(sessionId, 'sessionId'),
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          revokedAt: new Date(),
          revokedReason: 'rotated',
          replacedByJti,
        },
      },
      { returnDocument: 'after' },
    ).exec();
  }

  async revokeByJti(jti: string, reason: SessionRevocationReason): Promise<void> {
    await RefreshSessionModel.updateOne(
      { jti, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    ).exec();
  }

  async revokeFamily(familyId: string, reason: SessionRevocationReason): Promise<number> {
    const result = await RefreshSessionModel.updateMany(
      { familyId, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    ).exec();
    return result.modifiedCount;
  }

  async revokeAllForUser(userId: IdInput, reason: SessionRevocationReason): Promise<number> {
    const result = await RefreshSessionModel.updateMany(
      { userId: toObjectId(userId, 'userId'), revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    ).exec();
    return result.modifiedCount;
  }

  async hasReuseDetectedInFamily(familyId: string): Promise<boolean> {
    const found = await RefreshSessionModel.exists({
      familyId,
      revokedReason: 'reuse_detected',
    });
    return Boolean(found);
  }
}

export const refreshSessionRepository = new RefreshSessionRepository();
