import {
  ALLOWED_DOCUMENT_EXTENSIONS,
  ALLOWED_DOCUMENT_MIME_TYPES,
  DocumentStatus,
} from '@lensvault/shared';
import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';
import { SHA256_HEX_REGEX } from '../../common/constants/index.js';

export interface IDocument {
  ownerId: Types.ObjectId;
  title: string;
  originalFileName: string;
  mimeType: string;
  fileExtension: string;
  fileSize: number;
  storageKey: string;
  checksum: string;
  status: DocumentStatus;
  currentVersionId: Types.ObjectId | null;
  totalPages: number;
  totalChunks: number;
  wordCount: number;
  lastProcessedAt?: Date | null;
  processingError?: string | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DocumentEntity = HydratedDocument<IDocument>;

function stripInternalFields(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret.__v;
  delete ret.storageKey;
  delete ret.deletedAt;
  return ret;
}

const documentSchema = new Schema<IDocument>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'ownerId is required'],
    },
    title: {
      type: String,
      required: [true, 'Document title is required'],
      trim: true,
      minlength: [1, 'Document title cannot be empty'],
      maxlength: [200, 'Document title cannot exceed 200 characters'],
    },
    originalFileName: {
      type: String,
      required: [true, 'originalFileName is required'],
      trim: true,
      maxlength: [255, 'originalFileName cannot exceed 255 characters'],
    },
    mimeType: {
      type: String,
      required: [true, 'mimeType is required'],
      trim: true,
      enum: {
        values: [...ALLOWED_DOCUMENT_MIME_TYPES],
        message: 'Unsupported document MIME type',
      },
    },
    fileExtension: {
      type: String,
      required: [true, 'fileExtension is required'],
      trim: true,
      lowercase: true,
      enum: {
        values: [...ALLOWED_DOCUMENT_EXTENSIONS],
        message: 'Unsupported document file extension',
      },
    },
    fileSize: {
      type: Number,
      required: [true, 'fileSize is required'],
      min: [1, 'fileSize must be greater than 0'],
      validate: {
        validator: Number.isInteger,
        message: 'fileSize must be an integer',
      },
    },
    storageKey: {
      type: String,
      required: [true, 'storageKey is required'],
      trim: true,
      maxlength: [255, 'storageKey cannot exceed 255 characters'],
    },
    checksum: {
      type: String,
      required: [true, 'checksum is required'],
      trim: true,
      lowercase: true,
      match: [SHA256_HEX_REGEX, 'checksum must be a valid 64-character SHA-256 hex digest'],
    },
    status: {
      type: String,
      required: true,
      enum: {
        values: Object.values(DocumentStatus),
        message: 'Invalid document status',
      },
      default: DocumentStatus.UPLOADING,
    },
    currentVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'DocumentVersion',
      default: null,
    },
    totalPages: {
      type: Number,
      default: 0,
      min: [0, 'totalPages cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'totalPages must be an integer',
      },
    },
    totalChunks: {
      type: Number,
      default: 0,
      min: [0, 'totalChunks cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'totalChunks must be an integer',
      },
    },
    wordCount: {
      type: Number,
      default: 0,
      min: [0, 'wordCount cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'wordCount must be an integer',
      },
    },
    lastProcessedAt: {
      type: Date,
      default: null,
    },
    processingError: {
      type: String,
      trim: true,
      maxlength: [1000, 'processingError cannot exceed 1000 characters'],
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'documents',
    timestamps: true,
    toJSON: { transform: stripInternalFields },
    toObject: { transform: stripInternalFields },
  },
);

documentSchema.index({ ownerId: 1, createdAt: -1 });
documentSchema.index({ ownerId: 1, updatedAt: -1 });
documentSchema.index({ ownerId: 1, status: 1 });
documentSchema.index({ ownerId: 1, checksum: 1 });

export const DocumentModel: Model<IDocument> =
  (mongoose.models.Document as Model<IDocument> | undefined) ??
  mongoose.model<IDocument>('Document', documentSchema);
