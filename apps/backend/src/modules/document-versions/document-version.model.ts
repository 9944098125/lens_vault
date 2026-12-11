import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  ProcessingStageStatus,
  VersionProcessingStatus,
} from '@lensvault/shared';
import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';
import { SHA256_HEX_REGEX } from '../../common/constants/index.js';

export interface IDocumentVersion {
  documentId: Types.ObjectId;
  ownerId: Types.ObjectId;
  versionNumber: number;
  originalFileName: string;
  storageKey: string;
  checksum: string;
  fileSize: number;
  mimeType: string;
  processingStatus: VersionProcessingStatus;
  extractedTextStatus: ProcessingStageStatus;
  embeddingStatus: ProcessingStageStatus;
  totalPages: number;
  totalChunks: number;
  wordCount: number;
  characterCount: number;
  extractionStorageKey?: string | null;
  extractionVersion: number;
  extractionWarnings: string[];
  extractionError?: string | null;
  extractionStartedAt?: Date | null;
  extractionCompletedAt?: Date | null;
  chunkingError?: string | null;
  chunkingStartedAt?: Date | null;
  chunkingCompletedAt?: Date | null;
  embeddingModel?: string | null;
  embeddingDimensions?: number | null;
  embeddingError?: string | null;
  embeddingStartedAt?: Date | null;
  embeddingCompletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DocumentVersionEntity = HydratedDocument<IDocumentVersion>;

function stripInternalFields(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret.__v;
  delete ret.storageKey;
  delete ret.extractionStorageKey;
  return ret;
}

const documentVersionSchema = new Schema<IDocumentVersion>(
  {
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'Document',
      required: [true, 'documentId is required'],
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'ownerId is required'],
    },
    versionNumber: {
      type: Number,
      required: [true, 'versionNumber is required'],
      min: [1, 'versionNumber must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: 'versionNumber must be an integer',
      },
    },
    originalFileName: {
      type: String,
      required: [true, 'originalFileName is required'],
      trim: true,
      maxlength: [255, 'originalFileName cannot exceed 255 characters'],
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
    fileSize: {
      type: Number,
      required: [true, 'fileSize is required'],
      min: [1, 'fileSize must be greater than 0'],
      validate: {
        validator: Number.isInteger,
        message: 'fileSize must be an integer',
      },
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
    processingStatus: {
      type: String,
      required: true,
      enum: {
        values: Object.values(VersionProcessingStatus),
        message: 'Invalid processingStatus',
      },
      default: VersionProcessingStatus.PENDING,
    },
    extractedTextStatus: {
      type: String,
      required: true,
      enum: {
        values: Object.values(ProcessingStageStatus),
        message: 'Invalid extractedTextStatus',
      },
      default: ProcessingStageStatus.PENDING,
    },
    embeddingStatus: {
      type: String,
      required: true,
      enum: {
        values: Object.values(ProcessingStageStatus),
        message: 'Invalid embeddingStatus',
      },
      default: ProcessingStageStatus.PENDING,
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
    characterCount: {
      type: Number,
      default: 0,
      min: [0, 'characterCount cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'characterCount must be an integer',
      },
    },
    extractionStorageKey: {
      type: String,
      trim: true,
      maxlength: [255, 'extractionStorageKey cannot exceed 255 characters'],
      default: null,
    },
    extractionVersion: {
      type: Number,
      default: 1,
      min: [1, 'extractionVersion must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: 'extractionVersion must be an integer',
      },
    },
    extractionWarnings: {
      type: [String],
      default: [],
    },
    extractionError: {
      type: String,
      trim: true,
      maxlength: [1000, 'extractionError cannot exceed 1000 characters'],
      default: null,
    },
    extractionStartedAt: {
      type: Date,
      default: null,
    },
    extractionCompletedAt: {
      type: Date,
      default: null,
    },
    chunkingError: {
      type: String,
      trim: true,
      maxlength: [1000, 'chunkingError cannot exceed 1000 characters'],
      default: null,
    },
    chunkingStartedAt: {
      type: Date,
      default: null,
    },
    chunkingCompletedAt: {
      type: Date,
      default: null,
    },
    embeddingModel: {
      type: String,
      trim: true,
      maxlength: [200, 'embeddingModel cannot exceed 200 characters'],
      default: null,
    },
    embeddingDimensions: {
      type: Number,
      default: null,
      validate: {
        validator: (value: number | null) =>
          value === null || (Number.isInteger(value) && value >= 1),
        message: 'embeddingDimensions must be null or a positive integer',
      },
    },
    embeddingError: {
      type: String,
      trim: true,
      maxlength: [1000, 'embeddingError cannot exceed 1000 characters'],
      default: null,
    },
    embeddingStartedAt: {
      type: Date,
      default: null,
    },
    embeddingCompletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'document_versions',
    timestamps: true,
    toJSON: { transform: stripInternalFields },
    toObject: { transform: stripInternalFields },
  },
);

documentVersionSchema.index({ documentId: 1, versionNumber: -1 }, { unique: true });
documentVersionSchema.index({ ownerId: 1, documentId: 1, versionNumber: -1 });

export const DocumentVersionModel: Model<IDocumentVersion> =
  (mongoose.models.DocumentVersion as Model<IDocumentVersion> | undefined) ??
  mongoose.model<IDocumentVersion>('DocumentVersion', documentVersionSchema);
