import { env } from '../../config/env.js';
import { createLocalStorageProvider } from './local-storage.provider.js';
import type { StorageProvider } from './storage.types.js';

export * from './local-storage.provider.js';
export * from './storage.types.js';

export function createStorageProvider(baseDirectory = env.UPLOAD_DIR): StorageProvider {
  return createLocalStorageProvider(baseDirectory);
}

export const defaultStorageProvider: StorageProvider = createStorageProvider();
