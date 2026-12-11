import type {
  DeleteDocumentResponse,
  DocumentDetailResponse,
  DocumentSortOption,
  DocumentStatus,
  DocumentSummary,
  DocumentVersionSummary,
  PaginatedResponse,
} from '@lensvault/shared';

export type {
  DeleteDocumentResponse,
  DocumentDetailResponse,
  DocumentSortOption,
  DocumentVersionSummary,
};

export type DocumentFileTypeFilter = 'all' | '.pdf' | '.docx' | '.txt' | '.md';

export type DocumentStatusFilter = 'all' | Exclude<DocumentStatus, DocumentStatus.DELETED>;

export interface DocumentFilterState {
  search: string;
  fileType: DocumentFileTypeFilter;
  status: DocumentStatusFilter;
  sort: DocumentSortOption;
}

export interface DocumentsListParams {
  page?: number;
  limit?: number;
  search?: string;
  fileType?: DocumentFileTypeFilter;
  status?: DocumentStatusFilter;
  sort?: DocumentSortOption;
}

export type DocumentsListResponse = PaginatedResponse<DocumentSummary>;

export interface UploadDocumentInput {
  file: File;
  title?: string;
  onProgress?: (progressPercent: number) => void;
  signal?: AbortSignal;
}

export interface DocumentsApiCapabilities {
  list: boolean;
  upload: boolean;
  details: boolean;
  delete: boolean;
}
