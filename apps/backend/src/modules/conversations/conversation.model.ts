import mongoose, { type HydratedDocument, type Model, Schema, type Types } from 'mongoose';

export interface IConversation {
  ownerId: Types.ObjectId;
  title: string;
  documentIds: Types.ObjectId[];
  messageCount: number;
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ConversationEntity = HydratedDocument<IConversation>;

function stripVersionKey(_doc: unknown, ret: Record<string, unknown>): Record<string, unknown> {
  delete ret.__v;
  return ret;
}

const conversationSchema = new Schema<IConversation>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'ownerId is required'],
    },
    title: {
      type: String,
      required: [true, 'Conversation title is required'],
      trim: true,
      minlength: [1, 'Conversation title cannot be empty'],
      maxlength: [200, 'Conversation title cannot exceed 200 characters'],
    },
    documentIds: {
      type: [Schema.Types.ObjectId],
      ref: 'Document',
      default: [],
    },
    messageCount: {
      type: Number,
      default: 0,
      min: [0, 'messageCount cannot be negative'],
      validate: {
        validator: Number.isInteger,
        message: 'messageCount must be an integer',
      },
    },
    lastMessageAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
  },
  {
    collection: 'conversations',
    timestamps: true,
    toJSON: { transform: stripVersionKey },
    toObject: { transform: stripVersionKey },
  },
);

conversationSchema.index({ ownerId: 1, updatedAt: -1 });
conversationSchema.index({ ownerId: 1, lastMessageAt: -1 });

export const ConversationModel: Model<IConversation> =
  (mongoose.models.Conversation as Model<IConversation> | undefined) ??
  mongoose.model<IConversation>('Conversation', conversationSchema);
