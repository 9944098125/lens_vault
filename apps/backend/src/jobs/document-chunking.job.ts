import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  type DocumentChunkingService,
  documentChunkingService,
} from '../modules/documents/chunking/chunking-service.js';
import { documentEmbeddingJobRunner } from './document-embedding.job.js';

export interface ChunkingJobPayload {
  ownerId: string;
  documentId: string;
  versionId?: string;
}

/**
 * Bounded in-process FIFO job queue for document chunking after extraction.
 * Multi-instance production deployments should swap this runner for a persistent
 * distributed queue (e.g. BullMQ + Redis) invoking DocumentChunkingService.
 */
export class DocumentChunkingJobRunner {
  private readonly chunkingService: DocumentChunkingService;
  private readonly maxConcurrency: number;
  private readonly onChunkingSuccess?: (payload: ChunkingJobPayload) => void;
  private readonly pendingQueue: ChunkingJobPayload[] = [];
  private readonly activeOrQueuedKeys = new Set<string>();
  private readonly waitResolvers: Array<() => void> = [];
  private activeWorkers = 0;

  constructor(options?: {
    chunkingService?: DocumentChunkingService;
    maxConcurrency?: number;
    onChunkingSuccess?: (payload: ChunkingJobPayload) => void;
  }) {
    this.chunkingService = options?.chunkingService ?? documentChunkingService;
    this.maxConcurrency = Math.max(1, options?.maxConcurrency ?? env.CHUNKING_MAX_CONCURRENCY);
    this.onChunkingSuccess = options?.onChunkingSuccess;
  }

  private buildJobKey(payload: ChunkingJobPayload): string {
    return `${payload.ownerId}:${payload.documentId}:${payload.versionId ?? 'current'}`;
  }

  public enqueue(payload: ChunkingJobPayload): boolean {
    const key = this.buildJobKey(payload);
    if (this.activeOrQueuedKeys.has(key)) {
      return false;
    }

    this.activeOrQueuedKeys.add(key);
    this.pendingQueue.push(payload);
    this.pumpQueue();
    return true;
  }

  public getPendingCount(): number {
    return this.pendingQueue.length + this.activeWorkers;
  }

  public async drain(): Promise<void> {
    if (this.getPendingCount() === 0) {
      return;
    }
    await new Promise<void>((resolve) => {
      this.waitResolvers.push(resolve);
    });
  }

  private notifyIfIdle(): void {
    if (this.getPendingCount() === 0 && this.waitResolvers.length > 0) {
      const resolvers = this.waitResolvers.splice(0, this.waitResolvers.length);
      for (const resolve of resolvers) {
        resolve();
      }
    }
  }

  private pumpQueue(): void {
    while (this.activeWorkers < this.maxConcurrency && this.pendingQueue.length > 0) {
      const nextJob = this.pendingQueue.shift();
      if (!nextJob) break;

      this.activeWorkers += 1;
      void this.runJob(nextJob).finally(() => {
        this.activeWorkers -= 1;
        this.activeOrQueuedKeys.delete(this.buildJobKey(nextJob));
        this.pumpQueue();
        this.notifyIfIdle();
      });
    }
  }

  private async runJob(payload: ChunkingJobPayload): Promise<void> {
    try {
      await this.chunkingService.chunkDocumentVersion({
        ownerId: payload.ownerId,
        documentId: payload.documentId,
        ...(payload.versionId ? { versionId: payload.versionId } : {}),
      });
      this.onChunkingSuccess?.(payload);
    } catch (error) {
      logger.warn(
        {
          ownerId: payload.ownerId,
          documentId: payload.documentId,
          versionId: payload.versionId,
          message: error instanceof Error ? error.message : 'Chunking job failed',
        },
        'Background document chunking job failed safely',
      );
    }
  }
}

export const documentChunkingJobRunner = new DocumentChunkingJobRunner({
  onChunkingSuccess: (payload) => {
    documentEmbeddingJobRunner.enqueue(payload);
  },
});
