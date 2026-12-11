'use client';

import type { DocumentSummary } from '@lensvault/shared';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDisplayDate, formatFileSize } from '@/lib/utils';
import { DocumentActions } from './document-actions';
import { DocumentStatusBadge } from './document-status-badge';

interface DocumentTableProps {
  documents: readonly DocumentSummary[];
  onViewDetails?: (document: DocumentSummary) => void;
  onDelete?: (document: DocumentSummary) => void;
}

export function DocumentTable({ documents, onViewDetails, onDelete }: DocumentTableProps) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Document</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Size</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Uploaded</TableHead>
            <TableHead>Updated</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {documents.map((document) => (
            <TableRow key={document.id}>
              <TableCell className="max-w-[280px]">
                {onViewDetails ? (
                  <button
                    type="button"
                    onClick={() => onViewDetails(document)}
                    className="block max-w-full truncate text-left font-medium text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
                  >
                    {document.title}
                  </button>
                ) : (
                  <div className="truncate font-medium text-foreground">{document.title}</div>
                )}
                <div className="truncate text-xs text-muted-foreground">
                  {document.originalFileName}
                </div>
                {document.processingError ? (
                  <div className="truncate text-xs text-destructive" role="alert">
                    {document.processingError}
                  </div>
                ) : null}
              </TableCell>
              <TableCell className="text-xs text-muted-foreground uppercase">
                {document.fileExtension.replace('.', '')}
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                {formatFileSize(document.fileSize)}
              </TableCell>
              <TableCell>
                <DocumentStatusBadge status={document.status} />
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                {formatDisplayDate(document.createdAt)}
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                {formatDisplayDate(document.updatedAt)}
              </TableCell>
              <TableCell className="text-right">
                <DocumentActions
                  document={document}
                  onViewDetails={onViewDetails}
                  onDelete={onDelete}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
