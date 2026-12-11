import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';
import { SHA256_HEX_REGEX } from '../../common/constants/index.js';

export type SessionRevocationReason =
  'rotated' | 'logout' | 'logout_all' | 'reuse_detected' | 'expired';

export interface IRefreshSession {
  userId: Types.ObjectId;
  tokenHash: string;
  jti: string;
  familyId: string;
  replacedByJti?: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason?: SessionRevocationReason | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RefreshSessionDocument = HydratedDocument<IRefreshSession>;

function stripVersionKey(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret.__v;
  return ret;
}

const refreshSessionSchema = new Schema<IRefreshSession>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'userId is required'],
    },
    tokenHash: {
      type: String,
      required: [true, 'tokenHash is required'],
      trim: true,
      lowercase: true,
      match: [SHA256_HEX_REGEX, 'tokenHash must be a valid SHA-256 hex digest'],
    },
    jti: {
      type: String,
      required: [true, 'jti is required'],
      trim: true,
    },
    familyId: {
      type: String,
      required: [true, 'familyId is required'],
      trim: true,
    },
    replacedByJti: {
      type: String,
      trim: true,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: [true, 'expiresAt is required'],
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      enum: ['rotated', 'logout', 'logout_all', 'reuse_detected', 'expired'],
      default: null,
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: [500, 'userAgent cannot exceed 500 characters'],
      default: null,
    },
    ipAddress: {
      type: String,
      trim: true,
      maxlength: [100, 'ipAddress cannot exceed 100 characters'],
      default: null,
    },
  },
  {
    collection: 'refresh_sessions',
    timestamps: true,
    toJSON: { transform: stripVersionKey },
    toObject: { transform: stripVersionKey },
  },
);

refreshSessionSchema.index({ jti: 1 }, { unique: true });
refreshSessionSchema.index({ tokenHash: 1 }, { unique: true });
refreshSessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });
refreshSessionSchema.index({ familyId: 1, revokedAt: 1 });
refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshSessionModel: Model<IRefreshSession> =
  (mongoose.models.RefreshSession as Model<IRefreshSession> | undefined) ??
  mongoose.model<IRefreshSession>('RefreshSession', refreshSessionSchema);
