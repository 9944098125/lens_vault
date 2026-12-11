'use client';

import { DocumentStatus, type DocumentSummary } from '@lensvault/shared';
import { Eye, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

interface DocumentActionsProps {
  document: DocumentSummary;
  onViewDetails?: (document: DocumentSummary) => void;
  onDelete?: (document: DocumentSummary) => void;
}

export function DocumentActions({ document, onViewDetails, onDelete }: DocumentActionsProps) {
  const isDeleting =
    document.status === DocumentStatus.DELETING || document.status === DocumentStatus.DELETED;

  if (!onViewDetails && !onDelete) {
    return (
      <span className="text-xs text-muted-foreground" data-document-id={document.id}>
        —
      </span>
    );
  }

  return (
    <div className="inline-flex items-center justify-end gap-1" data-document-id={document.id}>
      {onViewDetails ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => onViewDetails(document)}
              aria-label={`Inspect ${document.title}`}
            >
              <Eye className="size-4" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Inspect details</TooltipContent>
        </Tooltip>
      ) : null}

      {onDelete ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => onDelete(document)}
              disabled={isDeleting}
              aria-label={`Delete ${document.title}`}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Delete document</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}
