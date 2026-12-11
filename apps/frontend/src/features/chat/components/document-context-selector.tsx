'use client';

import { DocumentStatus, type DocumentSummary } from '@lensvault/shared';
import {
  AlertCircle,
  Check,
  FileText,
  Globe,
  Layers,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DocumentStatusBadge } from '@/features/documents';
import { cn } from '@/lib/utils';

export type DocumentScopeMode = 'all' | 'selected';

interface DocumentContextSelectorProps {
  documents: readonly DocumentSummary[];
  scopeMode: DocumentScopeMode;
  onScopeModeChange?: (mode: DocumentScopeMode) => void;
  selectedDocumentIds: readonly string[];
  onToggleDocument?: (documentId: string) => void;
  onRemoveDocument?: (documentId: string) => void;
  isLoading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
}

function isDocumentRetrievable(status: DocumentStatus): boolean {
  return status === DocumentStatus.INDEXED || status === DocumentStatus.READY;
}

export function DocumentContextSelector({
  documents,
  scopeMode,
  onScopeModeChange,
  selectedDocumentIds,
  onToggleDocument,
  onRemoveDocument,
  isLoading = false,
  errorMessage = null,
  onRetry,
}: DocumentContextSelectorProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const { readyDocuments, pendingOrFailedDocuments } = useMemo(() => {
    const active = documents.filter((doc) => doc.status !== DocumentStatus.DELETED);
    const ready = active.filter((doc) => isDocumentRetrievable(doc.status));
    const other = active.filter((doc) => !isDocumentRetrievable(doc.status));
    return { readyDocuments: ready, pendingOrFailedDocuments: other };
  }, [documents]);

  const filteredReadyDocuments = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) {
      return readyDocuments;
    }
    return readyDocuments.filter(
      (doc) =>
        doc.title.toLowerCase().includes(term) || doc.originalFileName.toLowerCase().includes(term),
    );
  }, [readyDocuments, searchQuery]);

  const selectedDocuments = useMemo(
    () => readyDocuments.filter((doc) => selectedDocumentIds.includes(doc.id)),
    [readyDocuments, selectedDocumentIds],
  );

  return (
    <section
      aria-label="Document scope selection"
      className="rounded-lg border bg-card p-3.5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-foreground">
          <FileText className="size-3.5 text-primary" aria-hidden="true" />
          <span>Knowledge Scope</span>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Search scope mode">
          <Button
            type="button"
            variant={scopeMode === 'all' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={() => onScopeModeChange?.('all')}
          >
            <Globe className="mr-1.5 size-3" aria-hidden="true" />
            All ready ({readyDocuments.length})
          </Button>
          <Button
            type="button"
            variant={scopeMode === 'selected' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={() => onScopeModeChange?.('selected')}
          >
            <Layers className="mr-1.5 size-3" aria-hidden="true" />
            Selected ({selectedDocuments.length})
          </Button>
        </div>
      </div>

      {isLoading ? (
        <p className="mt-2 text-xs text-muted-foreground">Loading your workspace documents...</p>
      ) : errorMessage ? (
        <div
          role="alert"
          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            <span>Unable to load documents: {errorMessage}</span>
          </span>
          {onRetry ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 bg-background text-xs text-foreground"
              onClick={onRetry}
            >
              <RefreshCw className="mr-1.5 size-3" aria-hidden="true" />
              Retry
            </Button>
          ) : null}
        </div>
      ) : readyDocuments.length === 0 ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed bg-muted/20 p-3">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-foreground">
              {pendingOrFailedDocuments.length > 0
                ? 'Documents are still processing or failed'
                : 'No indexed documents uploaded yet'}
            </p>
            <p className="text-xs text-muted-foreground">
              {pendingOrFailedDocuments.length > 0
                ? `${pendingOrFailedDocuments.length} document(s) cannot be searched until indexing finishes.`
                : 'Upload PDF or DOCX documents to start asking grounded questions.'}
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="h-7 text-xs">
            <Link href="/documents">
              <Upload className="mr-1.5 size-3" aria-hidden="true" />
              Manage Documents
            </Link>
          </Button>
        </div>
      ) : scopeMode === 'all' ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Searching across all{' '}
          <strong className="font-medium text-foreground">{readyDocuments.length}</strong> indexed
          document{readyDocuments.length === 1 ? '' : 's'} in your vault.
          {pendingOrFailedDocuments.length > 0
            ? ` (${pendingOrFailedDocuments.length} processing/failed document(s) excluded.)`
            : ''}
        </p>
      ) : (
        <div className="mt-2.5 space-y-2.5">
          {selectedDocuments.length > 0 ? (
            <div className="flex flex-wrap gap-1.5" aria-label="Selected documents">
              {selectedDocuments.map((doc) => (
                <Badge key={doc.id} variant="secondary" className="gap-1 pr-1 text-xs font-normal">
                  <span className="max-w-[180px] truncate">{doc.title}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${doc.title}`}
                    onClick={() => (onRemoveDocument ?? onToggleDocument)?.(doc.id)}
                    className="rounded-sm p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Select at least one indexed document below to scope your question.
            </p>
          )}

          {readyDocuments.length > 4 ? (
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter ready documents..."
                aria-label="Filter selectable documents"
                className="h-8 pl-8 text-xs"
              />
            </div>
          ) : null}

          <div className="flex flex-wrap gap-1.5">
            {filteredReadyDocuments.map((doc) => {
              const isSelected = selectedDocumentIds.includes(doc.id);
              return (
                <button
                  key={doc.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onToggleDocument?.(doc.id)}
                  className={cn(
                    'inline-flex max-w-full items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors',
                    isSelected
                      ? 'border-primary bg-primary/10 font-medium text-primary'
                      : 'border-border bg-background text-foreground hover:bg-muted',
                  )}
                >
                  {isSelected ? <Check className="size-3 shrink-0" aria-hidden="true" /> : null}
                  <span className="max-w-[200px] truncate">{doc.title}</span>
                  <span className="text-[10px] uppercase text-muted-foreground">
                    {doc.fileExtension.replace('.', '')}
                  </span>
                </button>
              );
            })}
            {filteredReadyDocuments.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No ready documents match &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : null}
          </div>

          {pendingOrFailedDocuments.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-muted-foreground">
              <span>Not ready yet:</span>
              {pendingOrFailedDocuments.slice(0, 3).map((doc) => (
                <span key={doc.id} className="inline-flex items-center gap-1">
                  <span className="max-w-[140px] truncate">{doc.title}</span>
                  <DocumentStatusBadge status={doc.status} className="px-1.5 py-0 text-[10px]" />
                </span>
              ))}
              {pendingOrFailedDocuments.length > 3 ? (
                <span>+{pendingOrFailedDocuments.length - 3} more</span>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
