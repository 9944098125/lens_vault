import {
  DocumentStatus,
  type DocumentSummary,
  MAX_QA_QUESTION_LENGTH,
  MessageRole,
} from '@lensvault/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ChatView, CitationList, SafeMarkdown } from '@/features/chat';
import type { ConversationSummary } from '@/features/conversations';
import * as conversationsService from '@/features/conversations/services/conversations.service';
import * as documentsService from '@/features/documents/services/documents.service';
import { ClientApiError } from '@/lib/api-client';

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderWithQueryClient(ui: ReactNode) {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  );
}

const INDEXED_PDF_DOC: DocumentSummary = {
  id: 'doc-pdf-1',
  ownerId: 'user-1',
  title: 'Security Policy 2026',
  originalFileName: 'security-policy.pdf',
  mimeType: 'application/pdf',
  fileExtension: '.pdf',
  fileSize: 102_400,
  status: DocumentStatus.INDEXED,
  currentVersionId: 'ver-pdf-1',
  totalPages: 12,
  totalChunks: 24,
  processingError: null,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T12:00:00.000Z',
};

const INDEXED_DOCX_DOC: DocumentSummary = {
  id: 'doc-docx-2',
  ownerId: 'user-1',
  title: 'Onboarding Guide',
  originalFileName: 'onboarding-guide.docx',
  mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  fileExtension: '.docx',
  fileSize: 51_200,
  status: DocumentStatus.INDEXED,
  currentVersionId: 'ver-docx-1',
  totalPages: 0,
  totalChunks: 8,
  processingError: null,
  createdAt: '2026-12-10T11:00:00.000Z',
  updatedAt: '2026-12-10T12:00:00.000Z',
};

const PROCESSING_DOC: DocumentSummary = {
  ...INDEXED_DOCX_DOC,
  id: 'doc-proc-3',
  title: 'Draft Upload',
  originalFileName: 'draft.pdf',
  status: DocumentStatus.EMBEDDING,
  totalChunks: 0,
};

const SAMPLE_CONV: ConversationSummary = {
  id: 'conv-1',
  ownerId: 'user-1',
  title: 'Security Controls QA',
  documentIds: [],
  messageCount: 2,
  lastMessageAt: '2026-12-11T10:00:00.000Z',
  createdAt: '2026-12-11T09:50:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
};

describe('LensVault Chat Experience', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders empty state with suggested questions and allows starting a new conversation with Shift+Enter/Enter composer behavior', async () => {
    vi.spyOn(conversationsService, 'listConversations').mockResolvedValue({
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
    vi.spyOn(documentsService, 'listDocuments').mockResolvedValue({
      items: [INDEXED_PDF_DOC, PROCESSING_DOC],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 2,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    const createSpy = vi.spyOn(conversationsService, 'createConversation').mockResolvedValue({
      ...SAMPLE_CONV,
      id: 'conv-created',
      title: 'New Conversation',
      messageCount: 0,
    });
    const sendSpy = vi.spyOn(conversationsService, 'sendConversationMessage').mockResolvedValue({
      conversation: { ...SAMPLE_CONV, id: 'conv-created', messageCount: 2 },
      userMessage: {
        id: 'msg-u1',
        conversationId: 'conv-created',
        role: MessageRole.USER,
        content: 'What MFA rules apply?',
        citations: [],
        createdAt: '2026-12-11T10:00:00.000Z',
      },
      assistantMessage: {
        id: 'msg-a1',
        conversationId: 'conv-created',
        role: MessageRole.ASSISTANT,
        content: '**MFA Policy:** Admins must enable hardware tokens.',
        citations: [
          {
            citationId: 'source-1',
            documentId: INDEXED_PDF_DOC.id,
            documentVersionId: 'ver-pdf-1',
            chunkId: 'chunk-1',
            documentTitle: INDEXED_PDF_DOC.title,
            filename: INDEXED_PDF_DOC.originalFileName,
            pageNumber: 5,
            heading: 'Identity Controls',
            quotedText: 'Administrators must enable hardware MFA tokens before accessing prod.',
            relevanceScore: 0.96,
          },
        ],
        insufficientEvidence: false,
        createdAt: '2026-12-11T10:00:02.000Z',
      },
    });
    vi.spyOn(conversationsService, 'getConversation').mockResolvedValue({
      conversation: { ...SAMPLE_CONV, id: 'conv-created', messageCount: 2 },
      messages: [
        {
          id: 'msg-u1',
          conversationId: 'conv-created',
          role: MessageRole.USER,
          content: 'What MFA rules apply?',
          citations: [],
          createdAt: '2026-12-11T10:00:00.000Z',
        },
        {
          id: 'msg-a1',
          conversationId: 'conv-created',
          role: MessageRole.ASSISTANT,
          content: '**MFA Policy:** Admins must enable hardware tokens.',
          citations: [
            {
              citationId: 'source-1',
              documentId: INDEXED_PDF_DOC.id,
              documentVersionId: 'ver-pdf-1',
              chunkId: 'chunk-1',
              documentTitle: INDEXED_PDF_DOC.title,
              filename: INDEXED_PDF_DOC.originalFileName,
              pageNumber: 5,
              heading: 'Identity Controls',
              quotedText: 'Administrators must enable hardware MFA tokens before accessing prod.',
              relevanceScore: 0.96,
            },
          ],
          insufficientEvidence: false,
          createdAt: '2026-12-11T10:00:02.000Z',
        },
      ],
    });

    renderWithQueryClient(<ChatView />);

    await waitFor(() => {
      expect(screen.getByText('No conversations yet')).toBeInTheDocument();
      expect(screen.getByText('Summarize the main points in this document.')).toBeInTheDocument();
    });

    const input = screen.getByLabelText('Ask a question about your documents');
    const sendButton = screen.getByRole('button', { name: /send/i });
    expect(sendButton).toBeDisabled();

    // Character limit validation
    fireEvent.change(input, { target: { value: 'a'.repeat(MAX_QA_QUESTION_LENGTH + 1) } });
    expect(
      screen.getByText(`Question cannot exceed ${MAX_QA_QUESTION_LENGTH} characters.`),
    ).toBeInTheDocument();
    expect(sendButton).toBeDisabled();

    // Shift+Enter does NOT submit
    fireEvent.change(input, { target: { value: 'What MFA rules apply?' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(createSpy).not.toHaveBeenCalled();

    // Enter submits cleanly
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: false });
    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: 'conv-created',
          question: 'What MFA rules apply?',
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Admins must enable hardware tokens.')).toBeInTheDocument();
      expect(screen.getByText('Page 5')).toBeInTheDocument();
    });
  });

  it('supports document scope switching, conversation loading, insufficient-evidence notice, retry on error, mobile drawer, and delete confirmation', async () => {
    vi.spyOn(conversationsService, 'listConversations').mockResolvedValue({
      items: [SAMPLE_CONV],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(documentsService, 'listDocuments').mockResolvedValue({
      items: [INDEXED_PDF_DOC, INDEXED_DOCX_DOC, PROCESSING_DOC],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 3,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    vi.spyOn(conversationsService, 'getConversation').mockResolvedValue({
      conversation: SAMPLE_CONV,
      messages: [
        {
          id: 'msg-1',
          conversationId: SAMPLE_CONV.id,
          role: MessageRole.ASSISTANT,
          content: "I couldn't find enough information in your selected documents.",
          citations: [],
          insufficientEvidence: true,
          createdAt: '2026-12-11T10:00:00.000Z',
        },
      ],
    });

    const sendSpy = vi.spyOn(conversationsService, 'sendConversationMessage').mockRejectedValueOnce(
      new ClientApiError({
        message: 'Answer generation provider temporarily unavailable',
        statusCode: 503,
      }),
    );
    const deleteSpy = vi
      .spyOn(conversationsService, 'deleteConversation')
      .mockResolvedValue({ deleted: true, conversationId: SAMPLE_CONV.id });

    renderWithQueryClient(<ChatView />);

    await waitFor(() => {
      expect(screen.getByText('Security Controls QA')).toBeInTheDocument();
    });

    // Switch to Selected document scope and select DOCX document
    fireEvent.click(screen.getByRole('button', { name: /selected \(0\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /onboarding guide/i }));
    expect(screen.getByRole('button', { name: /remove onboarding guide/i })).toBeInTheDocument();

    // Load existing conversation
    fireEvent.click(screen.getByText('Security Controls QA'));
    await waitFor(() => {
      expect(
        screen.getByText(/Insufficient evidence in the selected document scope/i),
      ).toBeInTheDocument();
    });

    // Submit fails -> preserves draft & renders Retry action
    const input = screen.getByLabelText('Ask a question about your documents');
    fireEvent.change(input, { target: { value: 'Follow-up onboarding question' } });
    fireEvent.click(screen.getByRole('button', { name: /send/i }));

    await waitFor(() => {
      expect(sendSpy).toHaveBeenCalled();
      expect(
        screen.getByText('Answer generation provider temporarily unavailable'),
      ).toBeInTheDocument();
    });
    expect((input as HTMLTextAreaElement).value).toBe('Follow-up onboarding question');
    expect(screen.getByRole('button', { name: /retry answer/i })).toBeInTheDocument();

    // Mobile drawer button opens conversations dialog
    fireEvent.click(screen.getByRole('button', { name: /conversations \(1\)/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /conversations/i })).toBeInTheDocument();
    });

    // Delete conversation confirmation
    const deleteButtons = screen.getAllByRole('button', {
      name: `Delete conversation ${SAMPLE_CONV.title}`,
    });
    const firstDeleteBtn = deleteButtons[0];
    expect(firstDeleteBtn).toBeDefined();
    if (firstDeleteBtn) {
      fireEvent.click(firstDeleteBtn);
    }

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /delete conversation/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Conversation' }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith(SAMPLE_CONV.id);
    });
  });

  it('renders SafeMarkdown without raw HTML execution and toggles citation excerpts with accurate source links', () => {
    render(
      <div>
        <SafeMarkdown
          content={
            '## Summary\n- Item **bold** `<script>alert(1)</script>`\n<img src=x onerror=alert(1) />'
          }
        />
        <CitationList
          citations={[
            {
              citationId: 'source-1',
              documentId: 'doc-docx-99',
              documentVersionId: 'ver-9',
              chunkId: 'chunk-9',
              documentTitle: 'Architecture Spec',
              filename: 'architecture.docx',
              pageNumber: null,
              heading: 'Vector Isolation',
              quotedText: 'Every query passes through ownerId filtering inside MongoDB Atlas.',
            },
          ]}
        />
      </div>,
    );

    // Raw HTML tags are rendered safely as inert text, never live DOM nodes
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1) />')).toBeInTheDocument();

    // DOCX citation omits page badge and links cleanly to document detail view
    expect(screen.queryByText(/page /i)).toBeNull();
    expect(screen.getByText('Section: Vector Isolation')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view source/i })).toHaveAttribute(
      'href',
      '/documents?documentId=doc-docx-99',
    );

    const inspectBtn = screen.getByRole('button', { name: /inspect excerpt/i });
    expect(inspectBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(inspectBtn);
    expect(screen.getByRole('button', { name: /hide excerpt/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('shows all ready documents directly in Knowledge Scope and lets users select one immediately', async () => {
    vi.spyOn(conversationsService, 'listConversations').mockResolvedValue({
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
    vi.spyOn(documentsService, 'listDocuments').mockResolvedValue({
      items: [INDEXED_PDF_DOC, INDEXED_DOCX_DOC, PROCESSING_DOC],
      pagination: {
        page: 1,
        limit: 20,
        totalItems: 3,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    renderWithQueryClient(<ChatView />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /all ready \(2\)/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /security policy 2026/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /onboarding guide/i })).toBeInTheDocument();
    });

    // Clicking a ready document chip from All ready mode switches directly to Selected (1)
    fireEvent.click(screen.getByRole('button', { name: /onboarding guide/i }));
    expect(screen.getByRole('button', { name: /selected \(1\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /remove onboarding guide/i })).toBeInTheDocument();
  });
});
