'use client';

import type { DocumentSummary } from '@lensvault/shared';
import { FileText } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDisplayDate, formatFileSize } from '@/lib/utils';
import { DocumentActions } from './document-actions';
import { DocumentStatusBadge } from './document-status-badge';

interface DocumentCardProps {
  document: DocumentSummary;
  onViewDetails?: (document: DocumentSummary) => void;
  onDelete?: (document: DocumentSummary) => void;
}

export function DocumentCard({ document, onViewDetails, onDelete }: DocumentCardProps) {
  return (
    <Card className="shadow-xs">
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <FileText className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            {onViewDetails ? (
              <button
                type="button"
                onClick={() => onViewDetails(document)}
                className="block max-w-full truncate text-left text-sm font-medium text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {document.title}
              </button>
            ) : (
              <CardTitle className="truncate text-sm font-medium">{document.title}</CardTitle>
            )}
            <p className="truncate text-xs text-muted-foreground">{document.originalFileName}</p>
          </div>
        </div>
        <DocumentStatusBadge status={document.status} />
      </CardHeader>
      <CardContent className="space-y-2 pt-2 text-xs text-muted-foreground">
        {document.processingError ? (
          <p className="line-clamp-2 text-destructive" role="alert">
            {document.processingError}
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="uppercase">{document.fileExtension.replace('.', '')}</span>
            <span>{formatFileSize(document.fileSize)}</span>
            <span>Uploaded {formatDisplayDate(document.createdAt)}</span>
          </div>
          <DocumentActions document={document} onViewDetails={onViewDetails} onDelete={onDelete} />
        </div>
      </CardContent>
    </Card>
  );
}
