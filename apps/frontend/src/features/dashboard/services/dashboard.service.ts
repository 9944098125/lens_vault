import { DocumentStatus } from '@lensvault/shared';
import { listConversations } from '@/features/conversations/services/conversations.service';
import { listDocuments } from '@/features/documents/services/documents.service';
import type { DashboardSummary } from '../types/dashboard.types';

export const DASHBOARD_API_ENABLED = true;

const PROCESSING_DOCUMENT_STATUSES = new Set<DocumentStatus>([
  DocumentStatus.UPLOADING,
  DocumentStatus.UPLOADED,
  DocumentStatus.EXTRACTING,
  DocumentStatus.EXTRACTED,
  DocumentStatus.CHUNKING,
  DocumentStatus.CHUNKED,
  DocumentStatus.EMBEDDING,
  DocumentStatus.PROCESSING,
]);

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const [docsResponse, conversationsResponse] = await Promise.all([
    listDocuments({ page: 1, limit: 100 }),
    listConversations({ page: 1, limit: 100 }),
  ]);

  const docs = docsResponse.items;
  const readyDocuments = docs.filter(
    (doc) => doc.status === DocumentStatus.INDEXED || doc.status === DocumentStatus.READY,
  ).length;
  const processingDocuments = docs.filter((doc) =>
    PROCESSING_DOCUMENT_STATUSES.has(doc.status),
  ).length;

  return {
    stats: {
      totalDocuments: docsResponse.pagination.totalItems,
      readyDocuments,
      processingDocuments,
      totalConversations: conversationsResponse.pagination.totalItems,
    },
    recentDocuments: docs.slice(0, 5),
    recentConversations: conversationsResponse.items.slice(0, 5),
  };
}
