import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  type DocumentEmbeddingService,
  documentEmbeddingService,
} from '../modules/embeddings/embedding-service.js';

export interface EmbeddingJobPayload {
  ownerId: string;
  documentId: string;
  versionId?: string;
}

/**
 * Bounded in-process FIFO job queue for asynchronous embedding generation.
 * Multi-instance production deployments should swap this runner for a persistent
 * distributed queue (e.g. BullMQ + Redis) invoking DocumentEmbeddingService.
 */
export class DocumentEmbeddingJobRunner {
  private readonly embeddingService: DocumentEmbeddingService;
  private readonly maxConcurrency: number;
  private readonly pendingQueue: EmbeddingJobPayload[] = [];
  private readonly activeOrQueuedKeys = new Set<string>();
  private readonly waitResolvers: Array<() => void> = [];
  private activeWorkers = 0;

  constructor(options?: { embeddingService?: DocumentEmbeddingService; maxConcurrency?: number }) {
    this.embeddingService = options?.embeddingService ?? documentEmbeddingService;
    this.maxConcurrency = Math.max(1, options?.maxConcurrency ?? env.EMBEDDING_MAX_CONCURRENCY);
  }

  private buildJobKey(payload: EmbeddingJobPayload): string {
    return `${payload.ownerId}:${payload.documentId}:${payload.versionId ?? 'current'}`;
  }

  public enqueue(payload: EmbeddingJobPayload): boolean {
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

  private async runJob(payload: EmbeddingJobPayload): Promise<void> {
    try {
      await this.embeddingService.embedDocumentVersion({
        ownerId: payload.ownerId,
        documentId: payload.documentId,
        ...(payload.versionId ? { versionId: payload.versionId } : {}),
      });
    } catch (error) {
      logger.warn(
        {
          ownerId: payload.ownerId,
          documentId: payload.documentId,
          versionId: payload.versionId,
          message: error instanceof Error ? error.message : 'Embedding job failed',
        },
        'Background document embedding job failed safely',
      );
    }
  }
}

export const documentEmbeddingJobRunner = new DocumentEmbeddingJobRunner();
