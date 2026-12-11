import type { Metadata } from 'next';
import { DocumentsView } from '@/features/documents';

export const metadata: Metadata = {
  title: 'My Documents',
};

interface DocumentsPageProps {
  searchParams?: Promise<{ documentId?: string | string[] }>;
}

export default async function DocumentsPage({ searchParams }: DocumentsPageProps) {
  const resolved = searchParams ? await searchParams : undefined;
  const rawDocumentId = resolved?.documentId;
  const initialDocumentId = typeof rawDocumentId === 'string' ? rawDocumentId : null;
  return <DocumentsView initialDocumentId={initialDocumentId} />;
}
