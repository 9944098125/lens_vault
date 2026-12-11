export interface SaveFileInput {
  sourcePath: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}

export interface SaveBufferInput {
  content: Buffer;
  storageKey: string;
  mimeType: string;
}

export interface StoredFileMetadata {
  storageKey: string;
  sizeBytes: number;
}

export interface DeleteFileResult {
  existed: boolean;
}

export interface StorageProvider {
  readonly providerName: 'local' | 's3';
  generateStorageKey(ownerId: string, extension: string): string;
  save(input: SaveFileInput): Promise<StoredFileMetadata>;
  saveBuffer(input: SaveBufferInput): Promise<StoredFileMetadata>;
  readBuffer(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<DeleteFileResult>;
  exists(storageKey: string): Promise<boolean>;
}
