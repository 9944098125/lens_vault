import { MessageRole } from '@lensvault/shared';
import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';

export interface IMessageCitation {
  citationId?: string;
  documentId: Types.ObjectId;
  documentVersionId: Types.ObjectId;
  versionNumber?: number;
  chunkId: Types.ObjectId;
  documentTitle: string;
  filename?: string;
  pageNumber: number | null;
  pageRange?: { start: number; end: number } | null;
  heading?: string | null;
  headingPath?: string[];
  quotedText: string;
  relevanceScore?: number;
}

export interface IMessageTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface IMessage {
  conversationId: Types.ObjectId;
  ownerId: Types.ObjectId;
  role: MessageRole;
  content: string;
  citations: IMessageCitation[];
  retrievedChunkIds: Types.ObjectId[];
  documentVersionIds: Types.ObjectId[];
  insufficientEvidence: boolean;
  model?: string | null;
  tokenUsage?: IMessageTokenUsage | null;
  createdAt: Date;
}

export type MessageEntity = HydratedDocument<IMessage>;

function sanitizeMessageTransform(
  _doc: unknown,
  ret: Record<string, unknown>,
): Record<string, unknown> {
  delete ret.__v;
  return ret;
}

const citationSchema = new Schema<IMessageCitation>(
  {
    citationId: {
      type: String,
      trim: true,
      maxlength: [64, 'citationId cannot exceed 64 characters'],
    },
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'Document',
      required: [true, 'citation.documentId is required'],
    },
    documentVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'DocumentVersion',
      required: [true, 'citation.documentVersionId is required'],
    },
    versionNumber: {
      type: Number,
      min: [1, 'citation.versionNumber must be >= 1'],
    },
    chunkId: {
      type: Schema.Types.ObjectId,
      ref: 'DocumentChunk',
      required: [true, 'citation.chunkId is required'],
    },
    documentTitle: {
      type: String,
      required: [true, 'citation.documentTitle is required'],
      trim: true,
      maxlength: [200, 'citation.documentTitle cannot exceed 200 characters'],
    },
    filename: {
      type: String,
      trim: true,
      maxlength: [255, 'citation.filename cannot exceed 255 characters'],
    },
    pageNumber: {
      type: Number,
      default: null,
      validate: {
        validator: (value: number | null) =>
          value === null || (Number.isInteger(value) && value >= 1),
        message: 'citation.pageNumber must be null or a positive integer',
      },
    },
    pageRange: {
      type: {
        start: { type: Number, required: true, min: 1 },
        end: { type: Number, required: true, min: 1 },
      },
      _id: false,
      default: null,
    },
    heading: {
      type: String,
      trim: true,
      maxlength: [300, 'citation.heading cannot exceed 300 characters'],
      default: null,
    },
    headingPath: {
      type: [String],
      default: [],
    },
    quotedText: {
      type: String,
      required: [true, 'citation.quotedText is required'],
      trim: true,
      minlength: [1, 'citation.quotedText cannot be empty'],
    },
    relevanceScore: {
      type: Number,
      min: [0, 'citation.relevanceScore must be >= 0'],
      max: [1, 'citation.relevanceScore must be <= 1'],
    },
  },
  { _id: false },
);

const tokenUsageSchema = new Schema<IMessageTokenUsage>(
  {
    promptTokens: { type: Number, required: true, min: 0 },
    completionTokens: { type: Number, required: true, min: 0 },
    totalTokens: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const messageSchema = new Schema<IMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: [true, 'conversationId is required'],
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'ownerId is required'],
    },
    role: {
      type: String,
      required: [true, 'role is required'],
      enum: {
        values: Object.values(MessageRole),
        message: 'Invalid message role',
      },
    },
    content: {
      type: String,
      required: [true, 'Message content is required'],
      minlength: [1, 'Message content cannot be empty'],
    },
    citations: {
      type: [citationSchema],
      default: [],
    },
    retrievedChunkIds: {
      type: [Schema.Types.ObjectId],
      ref: 'DocumentChunk',
      default: [],
    },
    documentVersionIds: {
      type: [Schema.Types.ObjectId],
      ref: 'DocumentVersion',
      default: [],
    },
    insufficientEvidence: {
      type: Boolean,
      default: false,
    },
    model: {
      type: String,
      trim: true,
      default: null,
    },
    tokenUsage: {
      type: tokenUsageSchema,
      default: null,
    },
  },
  {
    collection: 'messages',
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: { transform: sanitizeMessageTransform },
    toObject: { transform: sanitizeMessageTransform },
  },
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ ownerId: 1, conversationId: 1, createdAt: 1 });

export const MessageModel: Model<IMessage> =
  (mongoose.models.Message as Model<IMessage> | undefined) ??
  mongoose.model<IMessage>('Message', messageSchema);
