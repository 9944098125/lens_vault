'use client';

import { FileText, Upload, X } from 'lucide-react';
import { type ChangeEvent, type DragEvent, useId, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn, formatFileSize } from '@/lib/utils';
import {
  getConfiguredMaxFileSizeBytes,
  getFileExtension,
  UPLOAD_ACCEPT_ATTRIBUTE,
  validateUploadFile,
} from '../utils/file-validation';

interface DocumentDropzoneProps {
  selectedFile: File | null;
  onFileSelect: (file: File | null) => void;
  maxFileSizeBytes?: number;
  disabled?: boolean;
  errorMessage?: string | null;
  onValidationError?: (message: string | null) => void;
}

export function DocumentDropzone({
  selectedFile,
  onFileSelect,
  maxFileSizeBytes = getConfiguredMaxFileSizeBytes(),
  disabled = false,
  errorMessage = null,
  onValidationError,
}: DocumentDropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragActive, setIsDragActive] = useState(false);

  const handleCandidateFile = (file: File | undefined) => {
    if (!file || disabled) return;

    const result = validateUploadFile(file, maxFileSizeBytes);
    if (!result.valid) {
      onFileSelect(null);
      onValidationError?.(result.error ?? 'Invalid document file selected.');
      return;
    }

    onValidationError?.(null);
    onFileSelect(file);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    handleCandidateFile(file);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled && !isDragActive) {
      setIsDragActive(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(false);
    if (disabled) return;
    const file = event.dataTransfer.files[0];
    handleCandidateFile(file);
  };

  const handleRemove = () => {
    if (disabled) return;
    onValidationError?.(null);
    onFileSelect(null);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors',
          isDragActive ? 'border-primary bg-primary/5' : 'border-border bg-muted/30',
          disabled ? 'cursor-not-allowed opacity-60' : 'hover:border-primary/60',
        )}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          tabIndex={-1}
          accept={UPLOAD_ACCEPT_ATTRIBUTE}
          onChange={handleInputChange}
          disabled={disabled}
          className="sr-only"
          aria-label="Choose PDF or DOCX file"
        />
        <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Upload className="size-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-foreground">
          Drag and drop your document here, or{' '}
          <Button
            type="button"
            variant="link"
            className="h-auto p-0 font-semibold"
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
          >
            browse files
          </Button>
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Supported formats: PDF (.pdf) and Word (.docx) up to {formatFileSize(maxFileSizeBytes)}
        </p>
      </div>

      {errorMessage ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {selectedFile ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <FileText className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{selectedFile.name}</p>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] uppercase">
                  {getFileExtension(selectedFile.name).replace('.', '') || 'file'}
                </Badge>
                <span>{formatFileSize(selectedFile.size)}</span>
              </div>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleRemove}
            disabled={disabled}
            aria-label="Remove selected file"
            className="shrink-0"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
