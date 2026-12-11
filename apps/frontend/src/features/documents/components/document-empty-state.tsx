import { FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/shared';

interface DocumentEmptyStateProps {
  title?: string;
  description?: string;
  action?: ReactNode;
}

export function DocumentEmptyState({
  title = 'No documents yet',
  description = 'Upload a PDF or Word document to inspect metadata and prepare your private knowledge vault.',
  action,
}: DocumentEmptyStateProps) {
  return <EmptyState icon={FileText} title={title} description={description} action={action} />;
}
