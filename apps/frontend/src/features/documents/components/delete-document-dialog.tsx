'use client';

import type { DocumentSummary } from '@lensvault/shared';
import { AlertTriangle, Info, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useDeleteDocument } from '../hooks/use-documents';
import { getDocumentsApiCapabilities } from '../services/documents.service';

interface DeleteDocumentDialogProps {
  document: DocumentSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (document: DocumentSummary) => void;
}

export function DeleteDocumentDialog({
  document,
  open,
  onOpenChange,
  onDeleted,
}: DeleteDocumentDialogProps) {
  const [confirmed, setConfirmed] = useState(false);
  const deleteMutation = useDeleteDocument();
  const deleteEnabled = getDocumentsApiCapabilities().delete;

  const isBusy = deleteMutation.isPending;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isBusy) {
      return;
    }
    if (!nextOpen) {
      setConfirmed(false);
      deleteMutation.reset();
    }
    onOpenChange(nextOpen);
  };

  const handleConfirmDelete = async () => {
    if (!document || !confirmed || !deleteEnabled || isBusy) {
      return;
    }

    try {
      await deleteMutation.mutateAsync(document.id);
      toast.success(`"${document.title}" deleted.`);
      setConfirmed(false);
      onOpenChange(false);
      onDeleted?.(document);
    } catch {
      // Handled via deleteMutation.error alert so user sees the actionable message.
    }
  };

  const errorMessage = (() => {
    if (!deleteMutation.error) return null;
    if (deleteMutation.error.statusCode === 401) {
      return 'Your session has expired. Please sign in again to delete documents.';
    }
    return deleteMutation.error.message;
  })();

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
            <span>Delete Document</span>
          </DialogTitle>
          <DialogDescription>
            {document
              ? `You are about to delete "${document.title}" (${document.originalFileName}).`
              : 'Review deletion impact before continuing.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Deleting this document removes the stored private file, document metadata, and version
            records. This action cannot be undone once processed by the server.
          </p>

          {!deleteEnabled ? (
            <Alert>
              <Info className="size-4" aria-hidden="true" />
              <AlertTitle>Backend deletion endpoint pending</AlertTitle>
              <AlertDescription>
                Document deletion is unavailable until the backend{' '}
                <code>DELETE /api/v1/documents/:id</code> endpoint is implemented. No stored files
                or document records will be modified.
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="flex items-start gap-2.5 rounded-md border bg-muted/30 p-3">
            <input
              id="confirm-document-delete"
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={isBusy || !deleteEnabled}
              className="mt-0.5 size-4 rounded border-input accent-destructive"
            />
            <Label
              htmlFor="confirm-document-delete"
              className="text-sm leading-snug font-normal text-foreground"
            >
              I confirm that I want to delete this document.
            </Label>
          </div>

          {errorMessage ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isBusy}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void handleConfirmDelete()}
            disabled={!deleteEnabled || !confirmed || !document || isBusy}
          >
            {isBusy ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                Deleting...
              </>
            ) : (
              'Delete Document'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
