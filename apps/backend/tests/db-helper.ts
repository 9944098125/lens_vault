import mongoose from 'mongoose';
import { disconnectDatabase, initializeDatabase } from '../src/integrations/database/connection.js';
import { RefreshSessionModel } from '../src/modules/auth/refresh-session.model.js';
import { ConversationModel } from '../src/modules/conversations/conversation.model.js';
import { DocumentChunkModel } from '../src/modules/document-chunks/document-chunk.model.js';
import { DocumentVersionModel } from '../src/modules/document-versions/document-version.model.js';
import { DocumentModel } from '../src/modules/documents/document.model.js';
import { MessageModel } from '../src/modules/messages/message.model.js';
import { UserModel } from '../src/modules/users/user.model.js';

export const TEST_SHA256 = 'a'.repeat(64);

export function createTestEmbedding(dimensions = 1536, fill = 0.01): number[] {
  return Array.from({ length: dimensions }, () => fill);
}

export async function setupTestDatabase(): Promise<void> {
  await initializeDatabase('mongodb://127.0.0.1:27017/lensvault_test');
  await Promise.all([
    UserModel.createIndexes(),
    RefreshSessionModel.createIndexes(),
    DocumentModel.createIndexes(),
    DocumentVersionModel.createIndexes(),
    DocumentChunkModel.createIndexes(),
    ConversationModel.createIndexes(),
    MessageModel.createIndexes(),
  ]);
}

export async function clearTestDatabase(): Promise<void> {
  const collections = mongoose.connection.collections;
  await Promise.all(Object.values(collections).map((collection) => collection.deleteMany({})));
}

export async function teardownTestDatabase(): Promise<void> {
  await disconnectDatabase();
}
