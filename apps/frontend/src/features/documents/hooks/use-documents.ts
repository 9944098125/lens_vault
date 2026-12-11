'use client';

import { DocumentStatus, ErrorCode, type DocumentSummary } from '@lensvault/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { ClientApiError } from '@/lib/api-client';
import {
  deleteDocument,
  getDocument,
  getDocumentsApiCapabilities,
  listDocuments,
  triggerDocumentChunking,
  triggerDocumentEmbedding,
  triggerDocumentExtraction,
  uploadDocument,
} from '../services/documents.service';
import type {
  DocumentDetailResponse,
  DocumentFilterState,
  DocumentsListParams,
  DocumentsListResponse,
  UploadDocumentInput,
} from '../types/document.types';

export const documentQueryKeys = {
  all: ['documents'] as const,
  list: (params?: DocumentsListParams) =>
    params
      ? ([...documentQueryKeys.all, 'list', params] as const)
      : ([...documentQueryKeys.all, 'list'] as const),
  detail: (documentId: string) => [...documentQueryKeys.all, 'detail', documentId] as const,
};

const IN_PROGRESS_STATUSES = new Set<DocumentStatus>([
  DocumentStatus.UPLOADING,
  DocumentStatus.UPLOADED,
  DocumentStatus.EXTRACTING,
  DocumentStatus.EXTRACTED,
  DocumentStatus.CHUNKING,
  DocumentStatus.CHUNKED,
  DocumentStatus.EMBEDDING,
  DocumentStatus.PROCESSING,
]);

export function useDocuments(params?: DocumentsListParams) {
  const capabilities = getDocumentsApiCapabilities();

  return useQuery<DocumentsListResponse, ClientApiError>({
    queryKey: documentQueryKeys.list(params),
    queryFn: () => listDocuments(params),
    enabled: capabilities.list,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((doc) => IN_PROGRESS_STATUSES.has(doc.status)) ? 2500 : false;
    },
    meta: { silentError: true },
  });
}

export function useDocumentDetails(documentId: string | null) {
  const capabilities = getDocumentsApiCapabilities();

  return useQuery<DocumentDetailResponse, ClientApiError>({
    queryKey: documentQueryKeys.detail(documentId ?? ''),
    queryFn: () => {
      if (!documentId) {
        throw new ClientApiError({
          message: 'Document ID is required.',
          statusCode: 400,
          code: ErrorCode.BAD_REQUEST,
        });
      }
      return getDocument(documentId);
    },
    enabled: Boolean(documentId) && capabilities.details,
    refetchInterval: (query) => {
      const status = query.state.data?.document.status;
      return status && IN_PROGRESS_STATUSES.has(status) ? 2500 : false;
    },
    meta: { silentError: true },
  });
}

export function useUploadDocument() {
  const queryClient = useQueryClient();
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const resetProgress = useCallback(() => {
    setUploadProgress(null);
  }, []);

  const mutation = useMutation<
    DocumentSummary,
    ClientApiError,
    Omit<UploadDocumentInput, 'onProgress'>
  >({
    mutationFn: async (input) => {
      if (!getDocumentsApiCapabilities().upload) {
        throw new ClientApiError({
          message:
            'Document upload is unavailable because the backend upload endpoint is not implemented yet.',
          statusCode: 501,
          code: ErrorCode.SERVICE_UNAVAILABLE,
        });
      }

      setUploadProgress(0);
      return uploadDocument({
        ...input,
        onProgress: (percent) => {
          setUploadProgress(percent);
        },
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: documentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    onSettled: () => {
      setUploadProgress(null);
    },
    meta: { silentError: true },
  });

  return {
    ...mutation,
    uploadProgress,
    resetProgress,
  };
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();

  return useMutation<void, ClientApiError, string>({
    mutationFn: async (documentId) => {
      if (!getDocumentsApiCapabilities().delete) {
        throw new ClientApiError({
          message:
            'Document deletion is unavailable because the backend delete endpoint is not implemented yet.',
          statusCode: 501,
          code: ErrorCode.SERVICE_UNAVAILABLE,
        });
      }
      await deleteDocument(documentId);
    },
    onSuccess: async (_data, documentId) => {
      queryClient.removeQueries({ queryKey: documentQueryKeys.detail(documentId) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: documentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['conversations'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    meta: { silentError: true },
  });
}

export function useRetryDocumentExtraction() {
  const queryClient = useQueryClient();

  return useMutation<{ queued: boolean; document: DocumentSummary }, ClientApiError, string>({
    mutationFn: (documentId) => triggerDocumentExtraction(documentId),
    onSuccess: async (_data, documentId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: documentQueryKeys.detail(documentId) }),
        queryClient.invalidateQueries({ queryKey: documentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    meta: { silentError: true },
  });
}

export function useRetryDocumentChunking() {
  const queryClient = useQueryClient();

  return useMutation<{ queued: boolean; document: DocumentSummary }, ClientApiError, string>({
    mutationFn: (documentId) => triggerDocumentChunking(documentId),
    onSuccess: async (_data, documentId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: documentQueryKeys.detail(documentId) }),
        queryClient.invalidateQueries({ queryKey: documentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    meta: { silentError: true },
  });
}

export function useRetryDocumentEmbedding() {
  const queryClient = useQueryClient();

  return useMutation<{ queued: boolean; document: DocumentSummary }, ClientApiError, string>({
    mutationFn: (documentId) => triggerDocumentEmbedding(documentId),
    onSuccess: async (_data, documentId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: documentQueryKeys.detail(documentId) }),
        queryClient.invalidateQueries({ queryKey: documentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    meta: { silentError: true },
  });
}

export function filterAndSortDocuments(
  documents: readonly DocumentSummary[],
  filters: DocumentFilterState,
): DocumentSummary[] {
  const normalizedSearch = filters.search.trim().toLowerCase();

  const visible = documents.filter((doc) => {
    if (doc.status === DocumentStatus.DELETED) {
      return false;
    }
    if (filters.fileType !== 'all' && doc.fileExtension.toLowerCase() !== filters.fileType) {
      return false;
    }
    if (filters.status !== 'all' && doc.status !== filters.status) {
      return false;
    }
    if (
      normalizedSearch.length > 0 &&
      !doc.title.toLowerCase().includes(normalizedSearch) &&
      !doc.originalFileName.toLowerCase().includes(normalizedSearch)
    ) {
      return false;
    }
    return true;
  });

  return [...visible].sort((a, b) => {
    switch (filters.sort) {
      case 'oldest':
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      case 'title_asc':
        return a.title.localeCompare(b.title);
      case 'size_desc':
        return b.fileSize - a.fileSize;
      case 'newest':
      default:
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
  });
}
