import { ChunkType, ExtractionMethod } from '@lensvault/shared';
import crypto from 'node:crypto';
import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';
import { SHA256_HEX_REGEX } from '../../common/constants/index.js';
import { env } from '../../config/env.js';

export interface IPageRange {
  start: number;
  end: number;
}

export interface IDocumentChunkMetadata {
  sourceType?: 'pdf' | 'docx';
  containsTable?: boolean;
  sectionTitle?: string | null;
  headingPath: string[];
  sourcePage?: number | null;
  chunkType: ChunkType;
  extractionMethod: ExtractionMethod;
}

export interface IChunkEmbeddingMetadata {
  model: string;
  dimensions: number;
  contentHash: string;
  generatedAt: Date;
}

export interface IDocumentChunk {
  ownerId: Types.ObjectId;
  documentId: Types.ObjectId;
  documentVersionId: Types.ObjectId;
  chunkIndex: number;
  content: string;
  contentHash: string;
  embedding?: number[];
  embeddingMetadata?: IChunkEmbeddingMetadata | null;
  tokenCount: number;
  pageNumber: number | null;
  pageRange?: IPageRange | null;
  metadata: IDocumentChunkMetadata;
  createdAt: Date;
  updatedAt: Date;
}

export type DocumentChunkEntity = HydratedDocument<IDocumentChunk>;

function stripVersionKey(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret.__v;
  return ret;
}

const pageRangeSchema = new Schema<IPageRange>(
  {
    start: {
      type: Number,
      required: true,
      min: [1, 'pageRange.start must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: 'pageRange.start must be an integer',
      },
    },
    end: {
      type: Number,
      required: true,
      min: [1, 'pageRange.end must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: 'pageRange.end must be an integer',
      },
    },
  },
  { _id: false },
);

pageRangeSchema.path('end').validate(function (this: IPageRange, value: number): boolean {
  return value >= this.start;
}, 'pageRange.end must be greater than or equal to pageRange.start');

const chunkMetadataSchema = new Schema<IDocumentChunkMetadata>(
  {
    sourceType: {
      type: String,
      enum: ['pdf', 'docx'],
      required: false,
    },
    containsTable: {
      type: Boolean,
      default: false,
    },
    sectionTitle: {
      type: String,
      trim: true,
      maxlength: [300, 'sectionTitle cannot exceed 300 characters'],
      default: null,
    },
    headingPath: {
      type: [String],
      default: [],
    },
    sourcePage: {
      type: Number,
      min: [1, 'sourcePage must be at least 1'],
      validate: {
        validator: (value: number | null | undefined) =>
          value === null || value === undefined || Number.isInteger(value),
        message: 'sourcePage must be an integer',
      },
      default: null,
    },
    chunkType: {
      type: String,
      required: true,
      enum: {
        values: Object.values(ChunkType),
        message: 'Invalid chunkType',
      },
      default: ChunkType.PARAGRAPH,
    },
    extractionMethod: {
      type: String,
      required: [true, 'metadata.extractionMethod is required'],
      enum: {
        values: Object.values(ExtractionMethod),
        message: 'Invalid extractionMethod',
      },
    },
  },
  { _id: false },
);

const chunkEmbeddingMetadataSchema = new Schema<IChunkEmbeddingMetadata>(
  {
    model: {
      type: String,
      required: true,
      trim: true,
      minlength: [1, 'embeddingMetadata.model is required'],
      maxlength: [200, 'embeddingMetadata.model cannot exceed 200 characters'],
    },
    dimensions: {
      type: Number,
      required: true,
      min: [1, 'embeddingMetadata.dimensions must be positive'],
      validate: {
        validator: Number.isInteger,
        message: 'embeddingMetadata.dimensions must be an integer',
      },
    },
    contentHash: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      match: [
        SHA256_HEX_REGEX,
        'embeddingMetadata.contentHash must be a valid 64-character SHA-256 hex digest',
      ],
    },
    generatedAt: {
      type: Date,
      required: true,
    },
  },
  { _id: false },
);

const documentChunkSchema = new Schema<IDocumentChunk>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'ownerId is required'],
    },
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'Document',
      required: [true, 'documentId is required'],
    },
    documentVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'DocumentVersion',
      required: [true, 'documentVersionId is required'],
    },
    chunkIndex: {
      type: Number,
      required: [true, 'chunkIndex is required'],
      min: [0, 'chunkIndex cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'chunkIndex must be an integer',
      },
    },
    content: {
      type: String,
      required: [true, 'Chunk content is required'],
      minlength: [1, 'Chunk content cannot be empty'],
    },
    contentHash: {
      type: String,
      required: [true, 'contentHash is required'],
      trim: true,
      lowercase: true,
      match: [SHA256_HEX_REGEX, 'contentHash must be a valid 64-character SHA-256 hex digest'],
    },
    embedding: {
      type: [Number],
      required: false,
      default: undefined,
      validate: {
        validator: (value: number[] | undefined | null) =>
          value === undefined ||
          value === null ||
          (Array.isArray(value) &&
            value.length === env.EMBEDDING_DIMENSIONS &&
            value.every((n) => typeof n === 'number' && Number.isFinite(n))),
        message: `embedding must be a finite numeric array of length ${env.EMBEDDING_DIMENSIONS}`,
      },
    },
    embeddingMetadata: {
      type: chunkEmbeddingMetadataSchema,
      default: null,
    },
    tokenCount: {
      type: Number,
      required: [true, 'tokenCount is required'],
      min: [0, 'tokenCount cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'tokenCount must be an integer',
      },
    },
    pageNumber: {
      type: Number,
      default: null,
      validate: {
        validator: (value: number | null) =>
          value === null || (Number.isInteger(value) && value >= 1),
        message: 'pageNumber must be null or a positive integer',
      },
    },
    pageRange: {
      type: pageRangeSchema,
      default: null,
    },
    metadata: {
      type: chunkMetadataSchema,
      required: [true, 'metadata is required'],
    },
  },
  {
    collection: 'document_chunks',
    timestamps: true,
    toJSON: { transform: stripVersionKey },
    toObject: { transform: stripVersionKey },
  },
);

documentChunkSchema.pre('validate', function computeDefaultContentHash() {
  if (!this.contentHash && typeof this.content === 'string' && this.content.length > 0) {
    this.contentHash = crypto.createHash('sha256').update(this.content, 'utf8').digest('hex');
  }
});

// Note: Never create a standard B-tree index on `embedding`; Atlas Vector Search
// manages the vector index separately via ATLAS_VECTOR_SEARCH_CONFIG.
documentChunkSchema.index({ documentVersionId: 1, chunkIndex: 1 }, { unique: true });
documentChunkSchema.index({ ownerId: 1, documentVersionId: 1 });
documentChunkSchema.index({ ownerId: 1, documentId: 1, documentVersionId: 1 });
documentChunkSchema.index({ ownerId: 1, documentId: 1, documentVersionId: 1, chunkIndex: 1 });

export const DocumentChunkModel: Model<IDocumentChunk> =
  (mongoose.models.DocumentChunk as Model<IDocumentChunk> | undefined) ??
  mongoose.model<IDocumentChunk>('DocumentChunk', documentChunkSchema);
