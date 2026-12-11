import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
} from '../../common/errors/app-error.js';
import type {
  DeleteFileResult,
  SaveBufferInput,
  SaveFileInput,
  StorageProvider,
  StoredFileMetadata,
} from './storage.types.js';

const SAFE_OWNER_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const SAFE_EXTENSION_REGEX = /^\.[a-z0-9]{2,8}$/;
const SAFE_STORAGE_KEY_REGEX = /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/;

function getNodeErrorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

export class LocalStorageProvider implements StorageProvider {
  public readonly providerName = 'local' as const;
  private readonly rootDir: string;
  private readonly rootWithSep: string;

  constructor(baseDirectory: string) {
    this.rootDir = path.resolve(baseDirectory);
    this.rootWithSep = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : `${this.rootDir}${path.sep}`;
  }

  public generateStorageKey(ownerId: string, extension: string): string {
    const normalizedExt = extension.trim().toLowerCase();
    if (!SAFE_OWNER_ID_REGEX.test(ownerId)) {
      throw new BadRequestError('Invalid owner identifier for storage key generation');
    }
    if (!SAFE_EXTENSION_REGEX.test(normalizedExt)) {
      throw new BadRequestError('Invalid file extension for storage key generation');
    }

    return `${ownerId}/${crypto.randomUUID()}${normalizedExt}`;
  }

  private resolveSafePath(storageKey: string): string {
    const normalizedKey = storageKey.trim();
    if (
      !normalizedKey ||
      normalizedKey.includes('\0') ||
      normalizedKey.includes('..') ||
      normalizedKey.includes('\\') ||
      normalizedKey.startsWith('/') ||
      !SAFE_STORAGE_KEY_REGEX.test(normalizedKey)
    ) {
      throw new BadRequestError('Invalid storage key');
    }

    const targetPath = path.resolve(this.rootDir, normalizedKey);
    if (!targetPath.startsWith(this.rootWithSep)) {
      throw new BadRequestError('Storage path escapes private root directory');
    }

    return targetPath;
  }

  public async save(input: SaveFileInput): Promise<StoredFileMetadata> {
    const targetPath = this.resolveSafePath(input.storageKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });

    let fileHandle: fs.FileHandle | null = null;
    try {
      fileHandle = await fs.open(targetPath, 'wx', 0o600);
      const sourceStream = fsSync.createReadStream(input.sourcePath);
      const targetStream = fileHandle.createWriteStream();
      await pipeline(sourceStream, targetStream);
      const stat = await fs.stat(targetPath);
      return {
        storageKey: input.storageKey,
        sizeBytes: stat.size,
      };
    } catch (error) {
      await fs.rm(targetPath, { force: true }).catch(() => undefined);

      if (getNodeErrorCode(error) === 'EEXIST') {
        throw new ConflictError('Generated storage key already exists');
      }
      if (error instanceof BadRequestError || error instanceof ConflictError) {
        throw error;
      }
      throw new InternalServerError('Failed to persist uploaded document in private storage');
    } finally {
      await fileHandle?.close().catch(() => undefined);
    }
  }

  public async saveBuffer(input: SaveBufferInput): Promise<StoredFileMetadata> {
    const targetPath = this.resolveSafePath(input.storageKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });

    let fileHandle: fs.FileHandle | null = null;
    try {
      fileHandle = await fs.open(targetPath, 'wx', 0o600);
      await fileHandle.writeFile(input.content);
      return {
        storageKey: input.storageKey,
        sizeBytes: input.content.byteLength,
      };
    } catch (error) {
      await fs.rm(targetPath, { force: true }).catch(() => undefined);

      if (getNodeErrorCode(error) === 'EEXIST') {
        throw new ConflictError('Generated storage key already exists');
      }
      if (error instanceof BadRequestError || error instanceof ConflictError) {
        throw error;
      }
      throw new InternalServerError('Failed to persist buffer in private storage');
    } finally {
      await fileHandle?.close().catch(() => undefined);
    }
  }

  public async readBuffer(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);

    try {
      return await fs.readFile(targetPath);
    } catch (error) {
      if (getNodeErrorCode(error) === 'ENOENT') {
        throw new NotFoundError('Stored document file not found');
      }
      throw new InternalServerError('Failed to read stored document file');
    }
  }

  public async delete(storageKey: string): Promise<DeleteFileResult> {
    const targetPath = this.resolveSafePath(storageKey);

    try {
      await fs.unlink(targetPath);
      return { existed: true };
    } catch (error) {
      if (getNodeErrorCode(error) === 'ENOENT') {
        return { existed: false };
      }
      throw new InternalServerError('Failed to delete stored document file');
    }
  }

  public async exists(storageKey: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(storageKey);

    try {
      await fs.access(targetPath, fsSync.constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }
}

export function createLocalStorageProvider(baseDirectory: string): StorageProvider {
  return new LocalStorageProvider(baseDirectory);
}
