'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Info, Loader2, Upload } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUploadDocument } from '../hooks/use-documents';
import { getDocumentsApiCapabilities } from '../services/documents.service';
import {
  deriveTitleFromFileName,
  getConfiguredMaxFileSizeBytes,
  uploadDocumentFormSchema,
  type UploadDocumentFormValues,
} from '../utils/file-validation';
import { DocumentDropzone } from './document-dropzone';

interface DocumentUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  maxFileSizeBytes?: number;
}

export function DocumentUploadDialog({
  open,
  onOpenChange,
  maxFileSizeBytes = getConfiguredMaxFileSizeBytes(),
}: DocumentUploadDialogProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const uploadMutation = useUploadDocument();
  const uploadEnabled = getDocumentsApiCapabilities().upload;

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<UploadDocumentFormValues>({
    resolver: zodResolver(uploadDocumentFormSchema),
    defaultValues: {
      title: '',
    },
  });

  const isBusy = isSubmitting || uploadMutation.isPending;

  const resetDialogState = () => {
    setSelectedFile(null);
    setFileError(null);
    uploadMutation.reset();
    uploadMutation.resetProgress();
    reset({ title: '' });
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isBusy) {
      return;
    }
    if (!nextOpen) {
      resetDialogState();
    }
    onOpenChange(nextOpen);
  };

  const handleFileSelect = (file: File | null) => {
    setSelectedFile(file);
    uploadMutation.reset();
    if (file) {
      setValue('title', deriveTitleFromFileName(file.name), { shouldValidate: true });
    } else {
      setValue('title', '', { shouldValidate: false });
    }
  };

  const onSubmit = async (values: UploadDocumentFormValues) => {
    if (!selectedFile) {
      setFileError('Please select a PDF or DOCX file to upload.');
      return;
    }
    if (isBusy) {
      return;
    }

    try {
      const created = await uploadMutation.mutateAsync({
        file: selectedFile,
        title: values.title,
      });
      toast.success(`"${created.title}" uploaded successfully.`);
      resetDialogState();
      onOpenChange(false);
    } catch {
      // Handled via uploadMutation.error inline alert so the user can retry cleanly.
    }
  };

  const apiErrorMessage = (() => {
    if (!uploadMutation.error) return null;
    if (uploadMutation.error.statusCode === 401) {
      return 'Your session has expired. Please sign in again to upload documents.';
    }
    return uploadMutation.error.message;
  })();

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload Document</DialogTitle>
          <DialogDescription>
            Add a private PDF or Word document to your LensVault library.
          </DialogDescription>
        </DialogHeader>

        {!uploadEnabled ? (
          <Alert>
            <Info className="size-4" aria-hidden="true" />
            <AlertTitle>Backend upload endpoint pending</AlertTitle>
            <AlertDescription>
              You can select and validate PDF or DOCX files here, while upload submission stays
              disabled until the backend <code>/api/v1/documents</code> endpoint is implemented.
            </AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <DocumentDropzone
            selectedFile={selectedFile}
            onFileSelect={handleFileSelect}
            maxFileSizeBytes={maxFileSizeBytes}
            disabled={isBusy}
            errorMessage={fileError}
            onValidationError={setFileError}
          />

          <div className="space-y-2">
            <Label htmlFor="upload-document-title">Document title</Label>
            <Input
              id="upload-document-title"
              placeholder="e.g. Q4 Security Compliance Report"
              disabled={isBusy}
              aria-invalid={Boolean(errors.title)}
              {...register('title')}
            />
            {errors.title ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.title.message}
              </p>
            ) : null}
          </div>

          {uploadMutation.isPending && uploadMutation.uploadProgress !== null ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Uploading document...</span>
                <span>{uploadMutation.uploadProgress}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={uploadMutation.uploadProgress}
                className="h-2 w-full overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className="h-full bg-primary transition-[width] duration-200"
                  style={{ width: `${uploadMutation.uploadProgress}%` }}
                />
              </div>
            </div>
          ) : null}

          {apiErrorMessage ? (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertDescription>{apiErrorMessage}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isBusy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!uploadEnabled || !selectedFile || isBusy}>
              {isBusy ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                  Uploading...
                </>
              ) : (
                <>
                  <Upload className="mr-2 size-4" aria-hidden="true" />
                  Upload Document
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
