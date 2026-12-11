import { z } from 'zod';
import { env } from '@/lib/env';
import { formatFileSize } from '@/lib/utils';

export const UPLOAD_SUPPORTED_EXTENSIONS = ['.pdf', '.docx'] as const;

export const UPLOAD_SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const UPLOAD_ACCEPT_ATTRIBUTE =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const EXTENSION_MIME_MAP: Record<(typeof UPLOAD_SUPPORTED_EXTENSIONS)[number], string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const GENERIC_BROWSER_MIME_TYPES = new Set(['', 'application/octet-stream']);

export interface FileValidationResult {
  valid: boolean;
  extension?: (typeof UPLOAD_SUPPORTED_EXTENSIONS)[number];
  error?: string;
}

export function getConfiguredMaxFileSizeBytes(): number {
  return env.NEXT_PUBLIC_MAX_FILE_SIZE_BYTES;
}

export function getFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot < 0) return '';
  return fileName.slice(lastDot).toLowerCase();
}

export function deriveTitleFromFileName(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^.]+$/, '');
  const normalized = withoutExtension.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return normalized.slice(0, 200) || 'Untitled Document';
}

export function validateUploadFile(
  file: File,
  maxFileSizeBytes: number = getConfiguredMaxFileSizeBytes(),
): FileValidationResult {
  const extension = getFileExtension(file.name);
  const matchedExtension = UPLOAD_SUPPORTED_EXTENSIONS.find((ext) => ext === extension);

  if (!matchedExtension) {
    return {
      valid: false,
      error: 'Unsupported file type. Only PDF (.pdf) and Word (.docx) files are allowed.',
    };
  }

  const normalizedMime = file.type.trim().toLowerCase();
  const expectedMime = EXTENSION_MIME_MAP[matchedExtension];
  if (!GENERIC_BROWSER_MIME_TYPES.has(normalizedMime) && normalizedMime !== expectedMime) {
    return {
      valid: false,
      error: `File content type (${file.type}) does not match ${matchedExtension.toUpperCase()} documents.`,
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      error: 'Selected file is empty (0 bytes). Please choose a non-empty document.',
    };
  }

  if (file.size > maxFileSizeBytes) {
    return {
      valid: false,
      error: `File size (${formatFileSize(file.size)}) exceeds the ${formatFileSize(maxFileSizeBytes)} limit.`,
    };
  }

  return {
    valid: true,
    extension: matchedExtension,
  };
}

export const uploadDocumentFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Document title is required')
    .max(200, 'Document title cannot exceed 200 characters'),
});

export type UploadDocumentFormValues = z.infer<typeof uploadDocumentFormSchema>;
