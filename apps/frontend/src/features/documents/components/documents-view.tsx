'use client';

import type { DocumentSummary } from '@lensvault/shared';
import { Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { filterAndSortDocuments, useDocuments } from '../hooks/use-documents';
import type { DocumentFilterState } from '../types/document.types';
import { DeleteDocumentDialog } from './delete-document-dialog';
import { DocumentDetailsDialog } from './document-details';
import { DocumentFilters } from './document-filters';
import { DocumentList } from './document-list';
import { DocumentUploadDialog } from './document-upload-dialog';

const INITIAL_FILTERS: DocumentFilterState = {
  search: '',
  fileType: 'all',
  status: 'all',
  sort: 'newest',
};

interface DocumentsViewProps {
  initialDocumentId?: string | null;
}

export function DocumentsView({ initialDocumentId = null }: DocumentsViewProps = {}) {
  const [filters, setFilters] = useState<DocumentFilterState>(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [selectedForDetails, setSelectedForDetails] = useState<DocumentSummary | null>(null);
  const [dismissedInitialId, setDismissedInitialId] = useState<string | null>(null);
  const [selectedForDelete, setSelectedForDelete] = useState<DocumentSummary | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState(filters.search);

  const linkedDocumentId =
    initialDocumentId && dismissedInitialId !== initialDocumentId ? initialDocumentId : null;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(filters.search);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  const documentsQuery = useDocuments({
    page,
    search: debouncedSearch.trim() || undefined,
    fileType: filters.fileType,
    status: filters.status,
    sort: filters.sort,
  });

  const visibleDocuments = useMemo(() => {
    const items = documentsQuery.data?.items ?? [];
    if (documentsQuery.isPlaceholderData && filters.search !== debouncedSearch) {
      return items;
    }
    return filterAndSortDocuments(items, filters);
  }, [debouncedSearch, documentsQuery.data, documentsQuery.isPlaceholderData, filters]);

  const hasActiveFilters =
    filters.search.trim().length > 0 || filters.fileType !== 'all' || filters.status !== 'all';

  const handleFiltersChange = (next: DocumentFilterState) => {
    setFilters(next);
    setPage(1);
  };

  const handleCloseDetails = () => {
    setSelectedForDetails(null);
    if (initialDocumentId) {
      setDismissedInitialId(initialDocumentId);
    }
    if (linkedDocumentId && typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('documentId')) {
        url.searchParams.delete('documentId');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }
  };

  const handleOpenDeleteFromDetails = (doc: DocumentSummary) => {
    handleCloseDetails();
    setSelectedForDelete(doc);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Documents"
        description="Upload and manage your private documents securely in your LensVault workspace."
        actions={
          <Button type="button" onClick={() => setUploadDialogOpen(true)}>
            <Upload className="mr-2 size-4" aria-hidden="true" />
            Upload Document
          </Button>
        }
      />

      <DocumentFilters filters={filters} onChange={handleFiltersChange} />

      <DocumentList
        documents={visibleDocuments}
        isLoading={documentsQuery.isLoading}
        errorMessage={documentsQuery.error?.message ?? null}
        onRetry={() => void documentsQuery.refetch()}
        hasActiveFilters={hasActiveFilters}
        pagination={documentsQuery.data?.pagination ?? null}
        onPageChange={setPage}
        onViewDetails={(doc) => setSelectedForDetails(doc)}
        onDelete={(doc) => setSelectedForDelete(doc)}
        onOpenUpload={() => setUploadDialogOpen(true)}
      />

      <DocumentUploadDialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen} />

      <DocumentDetailsDialog
        document={selectedForDetails}
        documentId={linkedDocumentId}
        open={Boolean(selectedForDetails || linkedDocumentId)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            handleCloseDetails();
          }
        }}
        onRequestDelete={handleOpenDeleteFromDetails}
      />

      <DeleteDocumentDialog
        document={selectedForDelete}
        open={Boolean(selectedForDelete)}
        onDeleted={() => {
          if (visibleDocuments.length <= 1 && page > 1) {
            setPage((prev) => Math.max(1, prev - 1));
          }
        }}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setSelectedForDelete(null);
          }
        }}
      />
    </div>
  );
}
