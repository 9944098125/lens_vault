import {
  DocumentStatus,
  type DocumentSummary,
  ErrorCode,
  ProcessingStageStatus,
  VersionProcessingStatus,
} from '@lensvault/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  DeleteDocumentDialog,
  DocumentDetails,
  DocumentDetailsDialog,
  DocumentList,
  DocumentUploadDialog,
  DocumentsView,
  documentQueryKeys,
  validateUploadFile,
} from '@/features/documents';
import * as documentsService from '@/features/documents/services/documents.service';
import { ClientApiError, apiClient } from '@/lib/api-client';

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderWithQueryClient(ui: ReactNode, queryClient = createQueryClient()) {
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>{ui}</TooltipProvider>
      </QueryClientProvider>,
    ),
  };
}

const SAMPLE_DOC_READY: DocumentSummary = {
  id: 'doc-ready-1',
  ownerId: '65f1a2b3c4d5e6f7a8b9c0d1',
  title: 'Architecture Whitepaper',
  originalFileName: 'architecture-whitepaper.pdf',
  mimeType: 'application/pdf',
  fileExtension: '.pdf',
  fileSize: 2_097_152,
  status: DocumentStatus.READY,
  currentVersionId: 'ver-1',
  totalPages: 18,
  totalChunks: 64,
  processingError: null,
  createdAt: '2026-12-09T10:00:00.000Z',
  updatedAt: '2026-12-10T12:00:00.000Z',
};

const SAMPLE_DOC_FAILED: DocumentSummary = {
  id: 'doc-failed-2',
  ownerId: '65f1a2b3c4d5e6f7a8b9c0d1',
  title: 'Corrupted Contract',
  originalFileName: 'contract.docx',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  fileExtension: '.docx',
  fileSize: 40_960,
  status: DocumentStatus.FAILED,
  currentVersionId: null,
  totalPages: 0,
  totalChunks: 0,
  processingError: 'Unable to parse malformed OOXML archive',
  createdAt: '2026-12-11T08:00:00.000Z',
  updatedAt: '2026-12-11T08:05:00.000Z',
};

describe('Document Management & Upload Experience', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('validates supported PDF/DOCX files and rejects unsupported, empty, or oversized files', () => {
    const pdfFile = new File(['%PDF-1.4'], 'report.pdf', { type: 'application/pdf' });
    expect(validateUploadFile(pdfFile, 1024 * 1024)).toEqual({ valid: true, extension: '.pdf' });

    // Browsers sometimes leave MIME blank for .docx drops
    const docxNoMime = new File(['PK'], 'proposal.docx', { type: '' });
    expect(validateUploadFile(docxNoMime, 1024 * 1024)).toEqual({
      valid: true,
      extension: '.docx',
    });

    const imageDisguised = new File(['png'], 'fake.pdf', { type: 'image/png' });
    const mimeResult = validateUploadFile(imageDisguised, 1024 * 1024);
    expect(mimeResult.valid).toBe(false);
    expect(mimeResult.error).toMatch(/does not match \.PDF/i);

    const txtFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const extResult = validateUploadFile(txtFile, 1024 * 1024);
    expect(extResult.valid).toBe(false);
    expect(extResult.error).toMatch(/only pdf \(\.pdf\) and word \(\.docx\)/i);

    const emptyPdf = new File([], 'empty.pdf', { type: 'application/pdf' });
    expect(validateUploadFile(emptyPdf, 1024 * 1024).valid).toBe(false);

    const bigPdf = new File(['x'.repeat(2048)], 'oversized.pdf', { type: 'application/pdf' });
    const sizeResult = validateUploadFile(bigPdf, 1024);
    expect(sizeResult.valid).toBe(false);
    expect(sizeResult.error).toMatch(/exceeds/i);
  });

  it('renders loading skeleton, error retry state, empty state with upload CTA, and document list items', () => {
    const onRetry = vi.fn();
    const onOpenUpload = vi.fn();

    const loadingRender = render(<DocumentList documents={[]} isLoading />);
    expect(screen.getByRole('status', { name: /loading documents/i })).toBeInTheDocument();
    loadingRender.unmount();

    const errorRender = render(
      <DocumentList documents={[]} errorMessage="Service offline" onRetry={onRetry} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Service offline');
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    errorRender.unmount();

    const emptyRender = render(<DocumentList documents={[]} onOpenUpload={onOpenUpload} />);
    expect(screen.getByText('No documents yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /upload document/i }));
    expect(onOpenUpload).toHaveBeenCalledTimes(1);
    emptyRender.unmount();

    renderWithQueryClient(
      <DocumentList
        documents={[SAMPLE_DOC_READY, SAMPLE_DOC_FAILED]}
        onViewDetails={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Architecture Whitepaper').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('architecture-whitepaper.pdf').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('2.0 MB').length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText('Unable to parse malformed OOXML archive').length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('shows honest pending notice in upload dialog when backend upload is disabled and supports drag/drop + file removal', async () => {
    vi.spyOn(documentsService, 'getDocumentsApiCapabilities').mockReturnValue({
      list: true,
      upload: false,
      details: true,
      delete: true,
    });

    renderWithQueryClient(<DocumentUploadDialog open onOpenChange={vi.fn()} />);

    expect(screen.getByText('Backend upload endpoint pending')).toBeInTheDocument();

    const submitButtons = screen.getAllByRole('button', { name: /upload document/i });
    const submitBtn = submitButtons[submitButtons.length - 1];
    expect(submitBtn).toBeDisabled();

    // Drag and drop a valid DOCX file
    const dropText = screen.getByText(/drag and drop your document here/i);
    const dropZone = dropText.closest('div');
    expect(dropZone).not.toBeNull();

    const validDocx = new File(['PK-DOCX'], 'quarterly_report.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    if (dropZone) {
      fireEvent.drop(dropZone, {
        dataTransfer: {
          files: [validDocx],
        },
      });
    }

    await waitFor(() => {
      expect(screen.getByText('quarterly_report.docx')).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Document title')).toHaveValue('quarterly report');
    expect(submitBtn).toBeDisabled();

    // Remove selected file before upload
    fireEvent.click(screen.getByRole('button', { name: /remove selected file/i }));
    expect(screen.queryByText('quarterly_report.docx')).not.toBeInTheDocument();
  });

  it('uploads via backend service with progress, invalidates queries on success, and prevents duplicate submits', async () => {
    vi.spyOn(documentsService, 'getDocumentsApiCapabilities').mockReturnValue({
      list: true,
      upload: true,
      details: true,
      delete: true,
    });
    vi.spyOn(documentsService, 'listDocuments').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    let resolveUpload!: (doc: DocumentSummary) => void;
    const uploadSpy = vi.spyOn(documentsService, 'uploadDocument').mockImplementation(
      ({ onProgress }) =>
        new Promise<DocumentSummary>((resolve) => {
          onProgress?.(45);
          resolveUpload = resolve;
        }),
    );

    const queryClient = createQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const onOpenChange = vi.fn();

    renderWithQueryClient(<DocumentUploadDialog open onOpenChange={onOpenChange} />, queryClient);

    const fileInput = screen.getByLabelText(/choose pdf or docx file/i);
    const pdf = new File(['%PDF-1.7'], 'security-policy.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdf] } });

    await waitFor(() => {
      expect(screen.getByText('security-policy.pdf')).toBeInTheDocument();
    });

    const submitBtn = screen.getByRole('button', { name: /upload document/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '45');
    });

    // Submit button is disabled while in-flight to prevent duplicate submissions
    expect(screen.getByRole('button', { name: /uploading\.\.\./i })).toBeDisabled();
    expect(uploadSpy).toHaveBeenCalledTimes(1);

    resolveUpload(SAMPLE_DOC_READY);

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: documentQueryKeys.all });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('displays actionable error and 401 session expiration feedback on upload failure', async () => {
    vi.spyOn(documentsService, 'getDocumentsApiCapabilities').mockReturnValue({
      list: true,
      upload: true,
      details: true,
      delete: true,
    });
    vi.spyOn(documentsService, 'uploadDocument').mockRejectedValue(
      new ClientApiError({
        message: 'Unauthorized',
        statusCode: 401,
        code: ErrorCode.UNAUTHORIZED,
      }),
    );

    const onOpenChange = vi.fn();
    renderWithQueryClient(<DocumentUploadDialog open onOpenChange={onOpenChange} />);

    const fileInput = screen.getByLabelText(/choose pdf or docx file/i);
    const pdf = new File(['%PDF-1.7'], 'expired.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdf] } });

    fireEvent.click(screen.getByRole('button', { name: /upload document/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/your session has expired\. please sign in again to upload documents\./i),
      ).toBeInTheDocument();
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('requires explicit confirmation for delete, handles disabled backend state, and invalidates queries on success', async () => {
    // 1. Backend delete disabled (honest unavailability)
    const capSpy = vi.spyOn(documentsService, 'getDocumentsApiCapabilities').mockReturnValue({
      list: true,
      upload: true,
      details: true,
      delete: false,
    });
    const disabledRender = renderWithQueryClient(
      <DeleteDocumentDialog document={SAMPLE_DOC_READY} open onOpenChange={vi.fn()} />,
    );
    expect(screen.getByText('Backend deletion endpoint pending')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete document/i })).toBeDisabled();
    disabledRender.unmount();

    // 2. Backend delete enabled: failure case then success case
    capSpy.mockReturnValue({
      list: true,
      upload: true,
      details: true,
      delete: true,
    });
    const deleteSpy = vi
      .spyOn(documentsService, 'deleteDocument')
      .mockRejectedValueOnce(
        new ClientApiError({
          message: 'Delete failed due to transient DB issue',
          statusCode: 500,
          code: ErrorCode.DATABASE_ERROR,
        }),
      )
      .mockResolvedValueOnce(undefined);

    const queryClient = createQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const onOpenChange = vi.fn();
    const onDeleted = vi.fn();

    renderWithQueryClient(
      <DeleteDocumentDialog
        document={SAMPLE_DOC_READY}
        open
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
      queryClient,
    );

    const deleteBtn = screen.getByRole('button', { name: /delete document/i });
    expect(deleteBtn).toBeDisabled();

    fireEvent.click(screen.getByLabelText(/i confirm that i want to delete this document/i));
    expect(deleteBtn).toBeEnabled();

    // First attempt fails and displays error without closing
    fireEvent.click(deleteBtn);
    await waitFor(() => {
      expect(screen.getByText('Delete failed due to transient DB issue')).toBeInTheDocument();
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    // Second attempt succeeds and invalidates caches
    fireEvent.click(deleteBtn);
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(SAMPLE_DOC_READY.id);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: documentQueryKeys.all });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
      expect(onDeleted).toHaveBeenCalledWith(SAMPLE_DOC_READY);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('renders DocumentDetails metadata and version history accurately for pending vs enabled details API', async () => {
    const unavailableRender = render(
      <DocumentDetails document={SAMPLE_DOC_FAILED} detailsApiEnabled={false} />,
    );
    expect(screen.getByText('Corrupted Contract')).toBeInTheDocument();
    expect(screen.getByText('Unable to parse malformed OOXML archive')).toBeInTheDocument();
    expect(
      screen.getByText(/version history is unavailable until the backend/i),
    ).toBeInTheDocument();
    unavailableRender.unmount();

    vi.spyOn(documentsService, 'getDocumentsApiCapabilities').mockReturnValue({
      list: true,
      upload: true,
      details: true,
      delete: true,
    });
    vi.spyOn(documentsService, 'getDocument').mockResolvedValue({
      document: SAMPLE_DOC_READY,
      versions: [
        {
          id: 'ver-1',
          documentId: SAMPLE_DOC_READY.id,
          versionNumber: 1,
          originalFileName: SAMPLE_DOC_READY.originalFileName,
          fileSize: SAMPLE_DOC_READY.fileSize,
          mimeType: SAMPLE_DOC_READY.mimeType,
          processingStatus: VersionProcessingStatus.READY,
          extractedTextStatus: ProcessingStageStatus.COMPLETED,
          embeddingStatus: ProcessingStageStatus.COMPLETED,
          totalPages: 18,
          totalChunks: 64,
          createdAt: SAMPLE_DOC_READY.createdAt,
          updatedAt: SAMPLE_DOC_READY.updatedAt,
        },
      ],
    });

    renderWithQueryClient(
      <DocumentDetailsDialog document={SAMPLE_DOC_READY} open onOpenChange={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText('v1')).toBeInTheDocument();
      expect(screen.getByText('Active version linked')).toBeInTheDocument();
    });
  });

  it('wires DocumentsView actions to upload, inspect details, and delete dialogs when list data is present', async () => {
    vi.spyOn(documentsService, 'getDocumentsApiCapabilities').mockReturnValue({
      list: true,
      upload: false,
      details: false,
      delete: false,
    });
    vi.spyOn(documentsService, 'listDocuments').mockResolvedValue({
      items: [SAMPLE_DOC_READY],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    renderWithQueryClient(<DocumentsView />);

    await waitFor(() => {
      expect(screen.getAllByText('Architecture Whitepaper').length).toBeGreaterThanOrEqual(1);
    });

    const [firstInspectBtn] = screen.getAllByRole('button', {
      name: /inspect architecture whitepaper/i,
    });
    expect(firstInspectBtn).toBeDefined();
    if (firstInspectBtn) {
      fireEvent.click(firstInspectBtn);
    }
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /document details/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /delete document/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /delete document/i })).toBeInTheDocument();
    });
  });

  it('sends FormData and calculates upload progress via apiClient in service layer', async () => {
    const progressValues: number[] = [];
    const postSpy = vi.spyOn(apiClient, 'post').mockImplementation(async (_url, _data, config) => {
      config?.onUploadProgress?.({ loaded: 500, total: 1000, bytes: 500, lengthComputable: true });
      config?.onUploadProgress?.({ loaded: 1000, total: 1000, bytes: 500, lengthComputable: true });
      return { data: { success: true, data: SAMPLE_DOC_READY } };
    });
    const deleteSpy = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: { success: true } });

    const file = new File(['%PDF-1.4'], 'architecture-whitepaper.pdf', {
      type: 'application/pdf',
    });

    const result = await documentsService.uploadDocument({
      file,
      title: 'Architecture Whitepaper',
      onProgress: (pct) => progressValues.push(pct),
    });

    expect(result.id).toBe(SAMPLE_DOC_READY.id);
    expect(progressValues).toEqual([50, 100]);
    expect(postSpy).toHaveBeenCalledTimes(1);
    const [url, body, config] = postSpy.mock.calls[0] ?? [];
    expect(url).toBe('/documents');
    expect(body).toBeInstanceOf(FormData);
    expect(config?.headers?.['Content-Type']).toBe('multipart/form-data');

    await documentsService.deleteDocument(SAMPLE_DOC_READY.id);
    expect(deleteSpy).toHaveBeenCalledWith(`/documents/${SAMPLE_DOC_READY.id}`);
  });

  it('displays embedding and indexed statuses and lets users retry failed embedding generation', async () => {
    const embedSpy = vi
      .spyOn(documentsService, 'triggerDocumentEmbedding')
      .mockResolvedValue({ queued: true, document: SAMPLE_DOC_READY });

    const failedEmbeddingDoc: DocumentSummary = {
      ...SAMPLE_DOC_READY,
      id: 'doc-embed-fail-1',
      status: DocumentStatus.EMBEDDING_FAILED,
      processingError: 'Embedding provider rate limit exceeded; retry scheduled later',
    };

    const onRetryEmbedding = vi.fn(async (doc: DocumentSummary) => {
      await documentsService.triggerDocumentEmbedding(doc.id);
    });

    const { rerender } = renderWithQueryClient(
      <DocumentDetails
        document={failedEmbeddingDoc}
        detailData={{
          document: failedEmbeddingDoc,
          versions: [
            {
              id: 'ver-embed-1',
              documentId: failedEmbeddingDoc.id,
              versionNumber: 1,
              originalFileName: failedEmbeddingDoc.originalFileName,
              fileSize: failedEmbeddingDoc.fileSize,
              mimeType: failedEmbeddingDoc.mimeType,
              processingStatus: VersionProcessingStatus.EMBEDDING_FAILED,
              extractedTextStatus: ProcessingStageStatus.COMPLETED,
              embeddingStatus: ProcessingStageStatus.FAILED,
              totalPages: 18,
              totalChunks: 64,
              embeddingModel: 'openai/text-embedding-3-small',
              embeddingDimensions: 1536,
              createdAt: '2026-12-09T10:00:00.000Z',
              updatedAt: '2026-12-10T12:00:00.000Z',
            },
          ],
        }}
        onRetryEmbedding={onRetryEmbedding}
      />,
    );

    expect(screen.getByText('Embedding Failed')).toBeInTheDocument();
    expect(screen.getByText(/openai\/text-embedding-3-small \(1536d\)/i)).toBeInTheDocument();
    const retryButton = screen.getByRole('button', { name: /retry embedding/i });
    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(embedSpy).toHaveBeenCalledWith(failedEmbeddingDoc.id);
    });

    rerender(
      <QueryClientProvider client={createQueryClient()}>
        <TooltipProvider>
          <DocumentDetails
            document={{
              ...failedEmbeddingDoc,
              status: DocumentStatus.INDEXED,
              processingError: null,
            }}
          />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Indexed')).toBeInTheDocument();
  });
});
