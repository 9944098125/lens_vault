import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  type DocumentExtractionService,
  documentExtractionService,
} from '../modules/documents/extraction/extraction-service.js';
import { documentChunkingJobRunner } from './document-chunking.job.js';

export interface ExtractionJobPayload {
  ownerId: string;
  documentId: string;
  versionId?: string;
}

/**
 * Bounded in-process FIFO job queue for local/single-instance development extraction.
 * Multi-instance production deployments should replace this runner with a persistent
 * distributed queue (e.g. BullMQ + Redis) while invoking DocumentExtractionService.
 */
export class DocumentExtractionJobRunner {
  private readonly extractionService: DocumentExtractionService;
  private readonly maxConcurrency: number;
  private readonly onExtractionSuccess?: (payload: ExtractionJobPayload) => void;
  private readonly pendingQueue: ExtractionJobPayload[] = [];
  private readonly activeOrQueuedKeys = new Set<string>();
  private readonly waitResolvers: Array<() => void> = [];
  private activeWorkers = 0;

  constructor(options?: {
    extractionService?: DocumentExtractionService;
    maxConcurrency?: number;
    onExtractionSuccess?: (payload: ExtractionJobPayload) => void;
  }) {
    this.extractionService = options?.extractionService ?? documentExtractionService;
    this.maxConcurrency = Math.max(1, options?.maxConcurrency ?? env.EXTRACTION_MAX_CONCURRENCY);
    this.onExtractionSuccess = options?.onExtractionSuccess;
  }

  private buildJobKey(payload: ExtractionJobPayload): string {
    return `${payload.ownerId}:${payload.documentId}:${payload.versionId ?? 'current'}`;
  }

  public enqueue(payload: ExtractionJobPayload): boolean {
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

  private async runJob(payload: ExtractionJobPayload): Promise<void> {
    try {
      await this.extractionService.extractDocumentVersion({
        ownerId: payload.ownerId,
        documentId: payload.documentId,
        ...(payload.versionId ? { versionId: payload.versionId } : {}),
      });
      this.onExtractionSuccess?.(payload);
    } catch (error) {
      logger.warn(
        {
          ownerId: payload.ownerId,
          documentId: payload.documentId,
          versionId: payload.versionId,
          message: error instanceof Error ? error.message : 'Extraction job failed',
        },
        'Background document extraction job failed safely',
      );
    }
  }
}

export const documentExtractionJobRunner = new DocumentExtractionJobRunner({
  onExtractionSuccess: (payload) => {
    documentChunkingJobRunner.enqueue(payload);
  },
});
