import type { DocumentSummary, PaginationMeta } from '@lensvault/shared';
import { ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import { ErrorState } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DocumentCard } from './document-card';
import { DocumentEmptyState } from './document-empty-state';
import { DocumentTable } from './document-table';

interface DocumentListProps {
  documents: readonly DocumentSummary[];
  isLoading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  hasActiveFilters?: boolean;
  pagination?: PaginationMeta | null;
  onPageChange?: (page: number) => void;
  onViewDetails?: (document: DocumentSummary) => void;
  onDelete?: (document: DocumentSummary) => void;
  onOpenUpload?: () => void;
}

function DocumentListSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading documents..."
      className="space-y-3 rounded-lg border bg-card p-4"
    >
      <span className="sr-only">Loading documents...</span>
      {[1, 2, 3].map((row) => (
        <div
          key={row}
          className="flex flex-col gap-2 rounded-md border border-border/60 p-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-32" />
          </div>
          <div className="flex items-center gap-3">
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-8 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DocumentList({
  documents,
  isLoading = false,
  errorMessage = null,
  onRetry,
  hasActiveFilters = false,
  pagination = null,
  onPageChange,
  onViewDetails,
  onDelete,
  onOpenUpload,
}: DocumentListProps) {
  if (isLoading) {
    return <DocumentListSkeleton />;
  }

  if (errorMessage) {
    return <ErrorState title="Unable to load documents" message={errorMessage} onRetry={onRetry} />;
  }

  if (documents.length === 0) {
    return (
      <div className="space-y-4">
        <DocumentEmptyState
          title={hasActiveFilters ? 'No matching documents' : 'No documents yet'}
          description={
            hasActiveFilters
              ? 'Try adjusting your search query, file type, or processing status filters.'
              : 'Upload your first PDF or Word document to inspect metadata and prepare your private vault.'
          }
          action={
            !hasActiveFilters && onOpenUpload ? (
              <Button type="button" onClick={onOpenUpload}>
                <Upload className="mr-2 size-4" aria-hidden="true" />
                Upload Document
              </Button>
            ) : undefined
          }
        />
        {pagination && pagination.totalPages > 1 && onPageChange ? (
          <nav
            aria-label="Documents pagination"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-3 text-xs text-muted-foreground"
          >
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.totalItems} total)
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onPageChange(Math.max(1, pagination.page - 1))}
                disabled={pagination.page <= 1}
              >
                <ChevronLeft className="mr-1 size-4" aria-hidden="true" />
                Previous
              </Button>
            </div>
          </nav>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:hidden">
        {documents.map((doc) => (
          <DocumentCard
            key={doc.id}
            document={doc}
            onViewDetails={onViewDetails}
            onDelete={onDelete}
          />
        ))}
      </div>
      <div className="hidden md:block">
        <DocumentTable documents={documents} onViewDetails={onViewDetails} onDelete={onDelete} />
      </div>

      {pagination && pagination.totalPages > 1 && onPageChange ? (
        <nav
          aria-label="Documents pagination"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-3 text-xs text-muted-foreground"
        >
          <span>
            Page {pagination.page} of {pagination.totalPages} ({pagination.totalItems} total)
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onPageChange(pagination.page - 1)}
              disabled={!pagination.hasPreviousPage}
            >
              <ChevronLeft className="mr-1 size-4" aria-hidden="true" />
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onPageChange(pagination.page + 1)}
              disabled={!pagination.hasNextPage}
            >
              Next
              <ChevronRight className="ml-1 size-4" aria-hidden="true" />
            </Button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
