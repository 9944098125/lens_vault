import type { DocumentSummary } from '@lensvault/shared';
import type { ConversationSummary } from '@/features/conversations';

export interface DashboardStatSummary {
  totalDocuments: number;
  readyDocuments: number;
  processingDocuments: number;
  totalConversations: number;
}

export interface DashboardSummary {
  stats: DashboardStatSummary;
  recentDocuments: DocumentSummary[];
  recentConversations: ConversationSummary[];
}
