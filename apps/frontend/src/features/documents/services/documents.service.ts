import type { ApiSuccessResponse, DocumentSummary } from '@lensvault/shared';
import { apiClient } from '@/lib/api-client';
import type {
  DocumentDetailResponse,
  DocumentsApiCapabilities,
  DocumentsListParams,
  DocumentsListResponse,
  UploadDocumentInput,
} from '../types/document.types';

/**
 * Capability boundary reflecting routes mounted in apps/backend/src/routes/index.ts.
 */
export const DOCUMENTS_API_CAPABILITIES: DocumentsApiCapabilities = {
  list: true,
  upload: true,
  details: true,
  delete: true,
};

export const DOCUMENTS_API_ENABLED = DOCUMENTS_API_CAPABILITIES.list;

export function getDocumentsApiCapabilities(): DocumentsApiCapabilities {
  return DOCUMENTS_API_CAPABILITIES;
}

export async function listDocuments(params?: DocumentsListParams): Promise<DocumentsListResponse> {
  const response = await apiClient.get<ApiSuccessResponse<DocumentsListResponse>>('/documents', {
    params,
  });
  return response.data.data;
}

export const fetchDocuments = listDocuments;

export async function getDocument(documentId: string): Promise<DocumentDetailResponse> {
  const response = await apiClient.get<ApiSuccessResponse<DocumentDetailResponse>>(
    `/documents/${encodeURIComponent(documentId)}`,
  );
  return response.data.data;
}

export async function uploadDocument({
  file,
  title,
  onProgress,
  signal,
}: UploadDocumentInput): Promise<DocumentSummary> {
  const formData = new FormData();
  formData.append('file', file);
  if (title?.trim()) {
    formData.append('title', title.trim());
  }

  const response = await apiClient.post<ApiSuccessResponse<DocumentSummary>>(
    '/documents',
    formData,
    {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      timeout: 60_000,
      signal,
      onUploadProgress: (event) => {
        if (!onProgress || !event.total || event.total <= 0) {
          return;
        }
        const percent = Math.min(100, Math.max(0, Math.round((event.loaded * 100) / event.total)));
        onProgress(percent);
      },
    },
  );

  return response.data.data;
}

export async function deleteDocument(documentId: string): Promise<void> {
  await apiClient.delete(`/documents/${encodeURIComponent(documentId)}`);
}

export async function triggerDocumentExtraction(
  documentId: string,
): Promise<{ queued: boolean; document: DocumentSummary }> {
  const response = await apiClient.post<
    ApiSuccessResponse<{ queued: boolean; document: DocumentSummary }>
  >(`/documents/${encodeURIComponent(documentId)}/extract`);
  return response.data.data;
}

export async function triggerDocumentChunking(
  documentId: string,
): Promise<{ queued: boolean; document: DocumentSummary }> {
  const response = await apiClient.post<
    ApiSuccessResponse<{ queued: boolean; document: DocumentSummary }>
  >(`/documents/${encodeURIComponent(documentId)}/chunk`);
  return response.data.data;
}

export async function triggerDocumentEmbedding(
  documentId: string,
): Promise<{ queued: boolean; document: DocumentSummary }> {
  const response = await apiClient.post<
    ApiSuccessResponse<{ queued: boolean; document: DocumentSummary }>
  >(`/documents/${encodeURIComponent(documentId)}/embed`);
  return response.data.data;
}
