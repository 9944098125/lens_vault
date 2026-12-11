import {
  type AuthenticatedUser,
  DocumentStatus,
  type DocumentSummary,
  ErrorCode,
} from '@lensvault/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getSafeRedirectPath } from '@/features/auth';
import { ChatView } from '@/features/chat';
import * as conversationsService from '@/features/conversations/services/conversations.service';
import { DashboardView } from '@/features/dashboard';
import * as dashboardHooks from '@/features/dashboard/hooks/use-dashboard';
import * as documentsService from '@/features/documents/services/documents.service';
import { ClientApiError } from '@/lib/api-client';
import { AuthProvider } from '@/providers/auth-provider';
import * as authService from '@/services/auth.service';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
  usePathname: () => '/chat',
}));

vi.mock('@/services/auth.service', () => ({
  signup: vi.fn(),
  login: vi.fn(),
  getCurrentUser: vi.fn(),
  refreshSession: vi.fn(),
  logout: vi.fn(),
  logoutAll: vi.fn(),
}));

const USER_A: AuthenticatedUser = {
  id: 'user-a-id',
  name: 'Alice Security',
  email: 'alice@lensvault.dev',
  avatar: null,
  isEmailVerified: true,
  isActive: true,
  lastLoginAt: null,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
};

const USER_B: AuthenticatedUser = {
  ...USER_A,
  id: 'user-b-id',
  name: 'Bob Second',
  email: 'bob@lensvault.dev',
};

const READY_DOC: DocumentSummary = {
  id: 'doc-ready-1',
  ownerId: USER_A.id,
  title: 'Security Spec',
  originalFileName: 'security-spec.pdf',
  mimeType: 'application/pdf',
  fileExtension: '.pdf',
  fileSize: 4096,
  status: DocumentStatus.INDEXED,
  currentVersionId: 'ver-1',
  totalPages: 4,
  totalChunks: 8,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
};

function renderWithQuery(ui: ReactNode, queryClient?: QueryClient) {
  const client =
    queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <AuthProvider>{ui}</AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>,
    ),
  };
}

describe('Frontend Security, Cache Isolation & Chat Hardening', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(authService.getCurrentUser).mockResolvedValue(USER_A);
  });

  it('rejects backslash and control-char open-redirect candidates cleanly', () => {
    expect(getSafeRedirectPath('/documents?documentId=123')).toBe('/documents?documentId=123');
    expect(getSafeRedirectPath('//evil.example')).toBeNull();
    expect(getSafeRedirectPath('/\\evil.example')).toBeNull();
    expect(getSafeRedirectPath('/chat\nLocation: https://evil.example')).toBeNull();
  });

  it('clears cached documents and conversations across login user switch so User B never sees User A cache', async () => {
    vi.mocked(authService.login).mockResolvedValue(USER_B);

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    queryClient.setQueryData(['documents', 'list'], { items: [READY_DOC] });
    queryClient.setQueryData(['conversations', 'list'], { items: [{ id: 'conv-a' }] });

    const { useAuth } = await import('@/hooks/use-auth');
    function Harness() {
      const { user, login } = useAuth();
      return (
        <div>
          <span>{user?.email ?? 'anon'}</span>
          <button
            type="button"
            onClick={() => void login({ email: USER_B.email, password: 'Password123!' })}
          >
            Switch
          </button>
        </div>
      );
    }

    renderWithQuery(<Harness />, queryClient);
    await waitFor(() => expect(screen.getByText('alice@lensvault.dev')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(screen.getByText('bob@lensvault.dev')).toBeInTheDocument());

    expect(queryClient.getQueryData(['documents', 'list'])).toBeUndefined();
    expect(queryClient.getQueryData(['conversations', 'list'])).toBeUndefined();
  });

  it('shows GET /documents errors explicitly in ChatView, prunes deleted docs from scope, and surfaces createConversation failures', async () => {
    const docsSpy = vi
      .spyOn(documentsService, 'listDocuments')
      .mockRejectedValueOnce(
        new ClientApiError({
          message: 'Document service temporarily unavailable',
          statusCode: 503,
          code: ErrorCode.SERVICE_UNAVAILABLE,
        }),
      )
      .mockResolvedValue({
        items: [READY_DOC],
        pagination: {
          page: 1,
          limit: 100,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });

    vi.spyOn(conversationsService, 'listConversations').mockResolvedValue({
      items: [
        {
          id: 'conv-with-deleted-doc',
          ownerId: USER_A.id,
          title: 'Old Thread',
          documentIds: ['deleted-doc-999'],
          messageCount: 1,
          lastMessageAt: '2026-12-11T00:00:00.000Z',
          createdAt: '2026-12-11T00:00:00.000Z',
          updatedAt: '2026-12-11T00:00:00.000Z',
        },
      ],
      pagination: {
        page: 1,
        limit: 100,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(conversationsService, 'getConversation').mockResolvedValue({
      conversation: {
        id: 'conv-with-deleted-doc',
        ownerId: USER_A.id,
        title: 'Old Thread',
        documentIds: ['deleted-doc-999'],
        messageCount: 1,
        lastMessageAt: '2026-12-11T00:00:00.000Z',
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
      },
      messages: [],
    });
    vi.spyOn(conversationsService, 'createConversation').mockRejectedValue(
      new ClientApiError({
        message: 'Conversation creation failed',
        statusCode: 503,
        code: ErrorCode.SERVICE_UNAVAILABLE,
      }),
    );

    renderWithQuery(<ChatView />);

    await waitFor(() => {
      expect(
        screen.getByText(/Unable to load documents: Document service temporarily unavailable/i),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(docsSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText(/Searching across all/i)).toBeInTheDocument();
    });

    // Submitting before selecting any conversation when createConversation fails displays error visibly
    const input = screen.getByLabelText(/ask a question about your documents/i);
    fireEvent.change(input, { target: { value: 'Summarize security controls' } });
    fireEvent.click(screen.getByRole('button', { name: /send/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Conversation creation failed');
    });

    // Selecting a conversation whose linked doc was deleted prunes it so Selected (0) matches cleanly
    const [selectConvButton] = screen.getAllByRole('button', { name: /old thread/i });
    if (!selectConvButton) {
      throw new Error('Expected conversation selection button');
    }
    fireEvent.click(selectConvButton);
    expect(screen.getByRole('button', { name: 'Selected (0)' })).toBeInTheDocument();
  });

  it('renders live DashboardView summary with clickable deep links and valid aria-labelledby headings', () => {
    vi.spyOn(dashboardHooks, 'useDashboardSummary').mockReturnValue({
      data: {
        stats: {
          totalDocuments: 1,
          readyDocuments: 1,
          processingDocuments: 0,
          totalConversations: 1,
        },
        recentDocuments: [READY_DOC],
        recentConversations: [
          {
            id: 'conv-1',
            ownerId: USER_A.id,
            title: 'Audit Review',
            documentIds: [READY_DOC.id],
            messageCount: 2,
            lastMessageAt: '2026-12-11T00:00:00.000Z',
            createdAt: '2026-12-11T00:00:00.000Z',
            updatedAt: '2026-12-11T00:00:00.000Z',
          },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof dashboardHooks.useDashboardSummary>);

    renderWithQuery(<DashboardView />);

    expect(document.getElementById('stats-heading')).toHaveTextContent('Workspace Overview');
    expect(document.getElementById('recent-docs-heading')).toHaveTextContent('Recent Documents');
    expect(document.getElementById('recent-chats-heading')).toHaveTextContent(
      'Recent Conversations',
    );
    expect(document.getElementById('quick-actions-heading')).toHaveTextContent('Quick Actions');

    const docLink = screen.getByRole('link', { name: /security spec/i });
    expect(docLink).toHaveAttribute('href', `/documents?documentId=${READY_DOC.id}`);
  });
});
