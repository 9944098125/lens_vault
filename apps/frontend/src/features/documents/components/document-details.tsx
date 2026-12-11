'use client';

import { DocumentStatus, type DocumentSummary } from '@lensvault/shared';
import { AlertCircle, FileText, History, Info, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { ErrorState, LoadingState } from '@/components/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { formatDisplayDate, formatFileSize } from '@/lib/utils';
import {
  useDocumentDetails,
  useRetryDocumentChunking,
  useRetryDocumentEmbedding,
  useRetryDocumentExtraction,
} from '../hooks/use-documents';
import { getDocumentsApiCapabilities } from '../services/documents.service';
import type { DocumentDetailResponse } from '../types/document.types';
import { DocumentStatusBadge } from './document-status-badge';

interface DocumentDetailsProps {
  document: DocumentSummary;
  detailData?: DocumentDetailResponse;
  isLoadingDetail?: boolean;
  detailError?: string | null;
  onRetryDetail?: () => void;
  detailsApiEnabled?: boolean;
  onRetryExtraction?: (document: DocumentSummary) => void | Promise<void>;
  isRetryingExtraction?: boolean;
  onRetryChunking?: (document: DocumentSummary) => void | Promise<void>;
  isRetryingChunking?: boolean;
  onRetryEmbedding?: (document: DocumentSummary) => void | Promise<void>;
  isRetryingEmbedding?: boolean;
  onRequestDelete?: (document: DocumentSummary) => void;
}

export function DocumentDetails({
  document,
  detailData,
  isLoadingDetail = false,
  detailError = null,
  onRetryDetail,
  detailsApiEnabled = getDocumentsApiCapabilities().details,
  onRetryExtraction,
  isRetryingExtraction = false,
  onRetryChunking,
  isRetryingChunking = false,
  onRetryEmbedding,
  isRetryingEmbedding = false,
  onRequestDelete,
}: DocumentDetailsProps) {
  const activeDocument = detailData?.document ?? document;
  const versions = detailData?.versions ?? [];
  const canRequestDelete =
    activeDocument.status !== DocumentStatus.DELETING &&
    activeDocument.status !== DocumentStatus.DELETED;
  const canRetryExtraction =
    Boolean(onRetryExtraction) &&
    (activeDocument.status === DocumentStatus.EXTRACTION_FAILED ||
      activeDocument.status === DocumentStatus.FAILED);
  const canRetryChunking =
    Boolean(onRetryChunking) && activeDocument.status === DocumentStatus.CHUNKING_FAILED;
  const canRetryEmbedding =
    Boolean(onRetryEmbedding) && activeDocument.status === DocumentStatus.EMBEDDING_FAILED;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <FileText className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <h3 className="truncate text-base font-semibold text-foreground">
              {activeDocument.title}
            </h3>
            <p className="truncate text-xs text-muted-foreground">
              {activeDocument.originalFileName}
            </p>
          </div>
        </div>
        <DocumentStatusBadge status={activeDocument.status} />
      </div>

      {activeDocument.processingError ? (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertDescription>{activeDocument.processingError}</AlertDescription>
        </Alert>
      ) : null}

      <dl className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/20 p-4 text-sm sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">File type</dt>
          <dd className="mt-0.5 font-medium break-all text-foreground">
            {activeDocument.fileExtension.replace('.', '').toUpperCase()}{' '}
            <span className="text-xs font-normal text-muted-foreground">
              ({activeDocument.mimeType})
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">File size</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatFileSize(activeDocument.fileSize)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Uploaded</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatDisplayDate(activeDocument.createdAt)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Last updated</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {formatDisplayDate(activeDocument.updatedAt)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Pages</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {activeDocument.totalPages > 0 ? activeDocument.totalPages : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Extracted words</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {activeDocument.wordCount && activeDocument.wordCount > 0
              ? activeDocument.wordCount.toLocaleString()
              : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Indexed chunks</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {activeDocument.totalChunks > 0 ? activeDocument.totalChunks : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Last processed</dt>
          <dd className="mt-0.5 font-medium text-foreground">
            {activeDocument.lastProcessedAt
              ? formatDisplayDate(activeDocument.lastProcessedAt)
              : '—'}
          </dd>
        </div>
      </dl>

      <Separator />

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <History className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Version history</span>
          </div>
          {activeDocument.currentVersionId ? (
            <Badge variant="outline" className="font-mono text-[11px]">
              Active version linked
            </Badge>
          ) : (
            <span className="text-xs text-muted-foreground">Pending initial version</span>
          )}
        </div>

        {isLoadingDetail ? (
          <LoadingState compact label="Loading version history..." />
        ) : detailError ? (
          <ErrorState
            title="Unable to load document details"
            message={detailError}
            onRetry={onRetryDetail}
          />
        ) : versions.length > 0 ? (
          <ul className="space-y-2">
            {versions.map((version) => (
              <li
                key={version.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">v{version.versionNumber}</span>
                    <span className="truncate text-muted-foreground">
                      {version.originalFileName}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    {formatFileSize(version.fileSize)} • {formatDisplayDate(version.createdAt)}
                    {version.wordCount && version.wordCount > 0
                      ? ` • ${version.wordCount.toLocaleString()} words`
                      : ''}
                    {version.embeddingModel && version.embeddingDimensions
                      ? ` • ${version.embeddingModel} (${version.embeddingDimensions}d)`
                      : ''}
                  </p>
                  {version.extractionWarnings && version.extractionWarnings.length > 0 ? (
                    <p className="text-warning-foreground dark:text-warning">
                      {version.extractionWarnings[0]}
                    </p>
                  ) : null}
                </div>
                <Badge variant="outline" className="capitalize">
                  {version.processingStatus.replace(/_/g, ' ')}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <Alert>
            <Info className="size-4" aria-hidden="true" />
            <AlertDescription>
              {detailsApiEnabled
                ? 'No version records were returned for this document.'
                : 'Version history is unavailable until the backend /api/v1/documents/:id details endpoint is implemented.'}
            </AlertDescription>
          </Alert>
        )}
      </div>

      {canRetryExtraction ||
      canRetryChunking ||
      canRetryEmbedding ||
      (onRequestDelete && canRequestDelete) ? (
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {canRetryExtraction && onRetryExtraction ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void onRetryExtraction(activeDocument)}
              disabled={isRetryingExtraction}
            >
              <RefreshCw className="mr-2 size-4" aria-hidden="true" />
              {isRetryingExtraction ? 'Queuing...' : 'Retry Extraction'}
            </Button>
          ) : null}
          {canRetryChunking && onRetryChunking ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void onRetryChunking(activeDocument)}
              disabled={isRetryingChunking}
            >
              <RefreshCw className="mr-2 size-4" aria-hidden="true" />
              {isRetryingChunking ? 'Queuing...' : 'Retry Chunking'}
            </Button>
          ) : null}
          {canRetryEmbedding && onRetryEmbedding ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void onRetryEmbedding(activeDocument)}
              disabled={isRetryingEmbedding}
            >
              <RefreshCw className="mr-2 size-4" aria-hidden="true" />
              {isRetryingEmbedding ? 'Queuing...' : 'Retry Embedding'}
            </Button>
          ) : null}
          {onRequestDelete && canRequestDelete ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => onRequestDelete(activeDocument)}
            >
              <Trash2 className="mr-2 size-4" aria-hidden="true" />
              Delete Document
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

interface DocumentDetailsDialogProps {
  document: DocumentSummary | null;
  documentId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRequestDelete?: (document: DocumentSummary) => void;
}

export function DocumentDetailsDialog({
  document,
  documentId = null,
  open,
  onOpenChange,
  onRequestDelete,
}: DocumentDetailsDialogProps) {
  const targetDocumentId = document?.id ?? documentId;
  const detailsEnabled = getDocumentsApiCapabilities().details;
  const detailsQuery = useDocumentDetails(open && targetDocumentId ? targetDocumentId : null);
  const resolvedDocument = document ?? detailsQuery.data?.document ?? null;
  const retryExtractionMutation = useRetryDocumentExtraction();
  const retryChunkingMutation = useRetryDocumentChunking();
  const retryEmbeddingMutation = useRetryDocumentEmbedding();

  const handleRetryExtraction = async (targetDocument: DocumentSummary) => {
    try {
      await retryExtractionMutation.mutateAsync(targetDocument.id);
      toast.success('Text extraction queued.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to queue extraction retry.');
    }
  };

  const handleRetryChunking = async (targetDocument: DocumentSummary) => {
    try {
      await retryChunkingMutation.mutateAsync(targetDocument.id);
      toast.success('Document chunking queued.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to queue chunking retry.');
    }
  };

  const handleRetryEmbedding = async (targetDocument: DocumentSummary) => {
    try {
      await retryEmbeddingMutation.mutateAsync(targetDocument.id);
      toast.success('Embedding generation queued.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to queue embedding retry.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Document Details</DialogTitle>
          <DialogDescription>
            Inspect document metadata, processing status, and version details.
          </DialogDescription>
        </DialogHeader>

        {resolvedDocument ? (
          <DocumentDetails
            document={resolvedDocument}
            detailData={detailsQuery.data}
            isLoadingDetail={detailsQuery.isLoading}
            detailError={detailsQuery.error?.message ?? null}
            onRetryDetail={() => void detailsQuery.refetch()}
            detailsApiEnabled={detailsEnabled}
            onRetryExtraction={handleRetryExtraction}
            isRetryingExtraction={retryExtractionMutation.isPending}
            onRetryChunking={handleRetryChunking}
            isRetryingChunking={retryChunkingMutation.isPending}
            onRetryEmbedding={handleRetryEmbedding}
            isRetryingEmbedding={retryEmbeddingMutation.isPending}
            onRequestDelete={onRequestDelete}
          />
        ) : detailsQuery.isLoading ? (
          <LoadingState compact label="Loading document details..." />
        ) : detailsQuery.error ? (
          detailsQuery.error.statusCode === 404 || detailsQuery.error.statusCode === 400 ? (
            <ErrorState
              title="Document unavailable"
              message="This document could not be found or may have been deleted."
            />
          ) : (
            <ErrorState
              title="Unable to load document details"
              message={detailsQuery.error.message}
              onRetry={() => void detailsQuery.refetch()}
            />
          )
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
