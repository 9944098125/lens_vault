import mongoose from 'mongoose';
import { DATABASE_CONNECTION_OPTIONS } from '../../config/database.js';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export type DatabaseConnectionState = 'disconnected' | 'connected' | 'connecting' | 'disconnecting';

const READY_STATE_MAP: Record<number, DatabaseConnectionState> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let listenersRegistered = false;

function registerConnectionListeners(): void {
  if (listenersRegistered) {
    return;
  }
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connection established');
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB connection re-established');
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });

  mongoose.connection.on('error', (error) => {
    logger.error({ err: error }, 'MongoDB connection error');
  });
}

export function getDatabaseStatus(): DatabaseConnectionState {
  return READY_STATE_MAP[mongoose.connection.readyState] ?? 'disconnected';
}

export async function initializeDatabase(uri: string = env.MONGODB_URI): Promise<void> {
  if (!uri || uri.trim().length === 0) {
    throw new Error('MongoDB connection URI is required');
  }

  if (mongoose.connection.readyState === 1) {
    return;
  }

  mongoose.set('strictQuery', true);
  registerConnectionListeners();

  try {
    await mongoose.connect(uri, DATABASE_CONNECTION_OPTIONS);
  } catch (error) {
    logger.error({ err: error }, 'Failed to connect to MongoDB');
    throw error;
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.disconnect();
  logger.info('MongoDB connection closed');
}
