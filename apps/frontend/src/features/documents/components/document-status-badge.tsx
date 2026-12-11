import { DocumentStatus } from '@lensvault/shared';
import { cva } from 'class-variance-authority';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const documentStatusVariants = cva('border font-medium capitalize', {
  variants: {
    status: {
      [DocumentStatus.UPLOADING]: 'border-border bg-secondary text-secondary-foreground',
      [DocumentStatus.UPLOADED]: 'border-primary/25 bg-primary/10 text-primary',
      [DocumentStatus.EXTRACTING]:
        'border-warning/35 bg-warning/15 text-warning-foreground dark:text-warning',
      [DocumentStatus.EXTRACTED]: 'border-primary/30 bg-primary/10 text-primary',
      [DocumentStatus.EXTRACTION_FAILED]:
        'border-destructive/30 bg-destructive/15 text-destructive',
      [DocumentStatus.CHUNKING]:
        'border-warning/35 bg-warning/15 text-warning-foreground dark:text-warning',
      [DocumentStatus.CHUNKED]: 'border-primary/35 bg-primary/15 text-primary',
      [DocumentStatus.CHUNKING_FAILED]: 'border-destructive/30 bg-destructive/15 text-destructive',
      [DocumentStatus.EMBEDDING]:
        'border-warning/35 bg-warning/15 text-warning-foreground dark:text-warning',
      [DocumentStatus.INDEXED]: 'border-success/30 bg-success/15 text-success',
      [DocumentStatus.EMBEDDING_FAILED]: 'border-destructive/30 bg-destructive/15 text-destructive',
      [DocumentStatus.PROCESSING]:
        'border-warning/35 bg-warning/15 text-warning-foreground dark:text-warning',
      [DocumentStatus.READY]: 'border-success/30 bg-success/15 text-success',
      [DocumentStatus.FAILED]: 'border-destructive/30 bg-destructive/15 text-destructive',
      [DocumentStatus.DELETING]: 'border-border bg-muted text-muted-foreground',
      [DocumentStatus.DELETED]: 'border-border bg-muted/60 text-muted-foreground line-through',
    },
  },
  defaultVariants: {
    status: DocumentStatus.UPLOADING,
  },
});

const STATUS_LABELS: Record<DocumentStatus, string> = {
  [DocumentStatus.UPLOADING]: 'Uploading',
  [DocumentStatus.UPLOADED]: 'Uploaded',
  [DocumentStatus.EXTRACTING]: 'Extracting',
  [DocumentStatus.EXTRACTED]: 'Extracted',
  [DocumentStatus.EXTRACTION_FAILED]: 'Extraction Failed',
  [DocumentStatus.CHUNKING]: 'Chunking',
  [DocumentStatus.CHUNKED]: 'Chunked',
  [DocumentStatus.CHUNKING_FAILED]: 'Chunking Failed',
  [DocumentStatus.EMBEDDING]: 'Embedding',
  [DocumentStatus.INDEXED]: 'Indexed',
  [DocumentStatus.EMBEDDING_FAILED]: 'Embedding Failed',
  [DocumentStatus.PROCESSING]: 'Processing',
  [DocumentStatus.READY]: 'Ready',
  [DocumentStatus.FAILED]: 'Failed',
  [DocumentStatus.DELETING]: 'Deleting',
  [DocumentStatus.DELETED]: 'Deleted',
};

interface DocumentStatusBadgeProps {
  status: DocumentStatus;
  className?: string;
}

export function DocumentStatusBadge({ status, className }: DocumentStatusBadgeProps) {
  return (
    <Badge variant="outline" className={cn(documentStatusVariants({ status }), className)}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}
