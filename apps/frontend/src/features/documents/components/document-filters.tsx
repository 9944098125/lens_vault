'use client';

import { DocumentStatus } from '@lensvault/shared';
import { FilterDropdown, type FilterOption, SearchInput } from '@/components/shared';
import type {
  DocumentFileTypeFilter,
  DocumentFilterState,
  DocumentSortOption,
  DocumentStatusFilter,
} from '../types/document.types';

const FILE_TYPE_OPTIONS: readonly FilterOption[] = [
  { value: 'all', label: 'All file types' },
  { value: '.pdf', label: 'PDF (.pdf)' },
  { value: '.docx', label: 'Word (.docx)' },
];

const STATUS_OPTIONS: readonly FilterOption[] = [
  { value: 'all', label: 'All statuses' },
  { value: DocumentStatus.UPLOADING, label: 'Uploading' },
  { value: DocumentStatus.UPLOADED, label: 'Uploaded' },
  { value: DocumentStatus.EXTRACTING, label: 'Extracting' },
  { value: DocumentStatus.EXTRACTED, label: 'Extracted' },
  { value: DocumentStatus.EXTRACTION_FAILED, label: 'Extraction Failed' },
  { value: DocumentStatus.CHUNKING, label: 'Chunking' },
  { value: DocumentStatus.CHUNKED, label: 'Chunked' },
  { value: DocumentStatus.CHUNKING_FAILED, label: 'Chunking Failed' },
  { value: DocumentStatus.EMBEDDING, label: 'Embedding' },
  { value: DocumentStatus.INDEXED, label: 'Indexed' },
  { value: DocumentStatus.EMBEDDING_FAILED, label: 'Embedding Failed' },
  { value: DocumentStatus.PROCESSING, label: 'Processing' },
  { value: DocumentStatus.READY, label: 'Ready' },
  { value: DocumentStatus.FAILED, label: 'Failed' },
  { value: DocumentStatus.DELETING, label: 'Deleting' },
];

const SORT_OPTIONS: readonly FilterOption[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'title_asc', label: 'Title (A–Z)' },
  { value: 'size_desc', label: 'Largest size' },
];

interface DocumentFiltersProps {
  filters: DocumentFilterState;
  onChange: (next: DocumentFilterState) => void;
}

export function DocumentFilters({ filters, onChange }: DocumentFiltersProps) {
  return (
    <div
      role="search"
      aria-label="Filter documents"
      className="flex flex-col gap-3 lg:flex-row lg:items-center"
    >
      <div className="flex-1">
        <SearchInput
          value={filters.search}
          onChange={(search) => onChange({ ...filters, search })}
          placeholder="Search documents by title or filename..."
          ariaLabel="Search documents"
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:items-center">
        <FilterDropdown
          label="Filter by file type"
          value={filters.fileType}
          onValueChange={(value) =>
            onChange({ ...filters, fileType: value as DocumentFileTypeFilter })
          }
          options={FILE_TYPE_OPTIONS}
        />
        <FilterDropdown
          label="Filter by processing status"
          value={filters.status}
          onValueChange={(value) => onChange({ ...filters, status: value as DocumentStatusFilter })}
          options={STATUS_OPTIONS}
        />
        <FilterDropdown
          label="Sort documents"
          value={filters.sort}
          onValueChange={(value) => onChange({ ...filters, sort: value as DocumentSortOption })}
          options={SORT_OPTIONS}
        />
      </div>
    </div>
  );
}
