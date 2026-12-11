import { type AuthenticatedUser, DocumentStatus, type DocumentSummary } from '@lensvault/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell, ThemeToggle, UserMenu } from '@/components/layout';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ChatView } from '@/features/chat';
import * as conversationsService from '@/features/conversations/services/conversations.service';
import { DashboardView } from '@/features/dashboard';
import * as dashboardHooks from '@/features/dashboard/hooks/use-dashboard';
import {
  DocumentList,
  DocumentStatusBadge,
  DocumentsView,
  filterAndSortDocuments,
} from '@/features/documents';
import * as documentsService from '@/features/documents/services/documents.service';
import { SettingsView } from '@/features/settings';
import { ClientApiError } from '@/lib/api-client';
import { AuthProvider } from '@/providers/auth-provider';
import * as authService from '@/services/auth.service';

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockSetTheme = vi.fn();
let mockPathname = '/dashboard';
let mockTheme = 'light';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({
    theme: mockTheme,
    resolvedTheme: mockTheme === 'dark' ? 'dark' : 'light',
    setTheme: mockSetTheme,
  }),
}));

vi.mock('@/services/auth.service', () => ({
  signup: vi.fn(),
  login: vi.fn(),
  getCurrentUser: vi.fn(),
  refreshSession: vi.fn(),
  logout: vi.fn(),
  logoutAll: vi.fn(),
}));

const SAMPLE_USER: AuthenticatedUser = {
  id: '65f1a2b3c4d5e6f7a8b9c0d1',
  name: 'Alice Johnson',
  email: 'alice@lensvault.dev',
  avatar: null,
  isEmailVerified: true,
  isActive: true,
  lastLoginAt: null,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
};

const SAMPLE_DOCS: DocumentSummary[] = [
  {
    id: 'doc-1',
    ownerId: SAMPLE_USER.id,
    title: 'Security Architecture',
    originalFileName: 'security-arch.pdf',
    mimeType: 'application/pdf',
    fileExtension: '.pdf',
    fileSize: 20480,
    status: DocumentStatus.READY,
    currentVersionId: 'ver-1',
    totalPages: 12,
    totalChunks: 45,
    createdAt: '2026-12-10T10:00:00.000Z',
    updatedAt: '2026-12-10T10:00:00.000Z',
  },
  {
    id: 'doc-2',
    ownerId: SAMPLE_USER.id,
    title: 'Deleted Draft',
    originalFileName: 'deleted.txt',
    mimeType: 'text/plain',
    fileExtension: '.txt',
    fileSize: 512,
    status: DocumentStatus.DELETED,
    currentVersionId: null,
    totalPages: 1,
    totalChunks: 0,
    createdAt: '2026-12-11T10:00:00.000Z',
    updatedAt: '2026-12-11T10:00:00.000Z',
  },
  {
    id: 'doc-3',
    ownerId: SAMPLE_USER.id,
    title: 'Onboarding Notes',
    originalFileName: 'onboarding.md',
    mimeType: 'text/markdown',
    fileExtension: '.md',
    fileSize: 4096,
    status: DocumentStatus.PROCESSING,
    currentVersionId: 'ver-3',
    totalPages: 3,
    totalChunks: 0,
    createdAt: '2026-12-11T09:00:00.000Z',
    updatedAt: '2026-12-11T09:00:00.000Z',
  },
];

function renderWithProviders(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>{ui}</TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('SaaS Dashboard, Shell, Navigation & Design System', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/dashboard';
    mockTheme = 'light';
    vi.mocked(authService.getCurrentUser).mockResolvedValue(SAMPLE_USER);
  });

  it('renders sidebar navigation with active highlight, collapsible state, and mobile drawer', async () => {
    mockPathname = '/documents';
    renderWithProviders(
      <AppShell>
        <div>Workspace Content</div>
      </AppShell>,
    );

    const docsLink = screen.getByRole('link', { name: 'My Documents' });
    expect(docsLink).toHaveAttribute('href', '/documents');
    expect(docsLink).toHaveAttribute('aria-current', 'page');

    const collapseBtn = screen.getByRole('button', { name: /collapse sidebar/i });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(collapseBtn);

    const expandBtn = screen.getByRole('button', { name: /expand sidebar/i });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');

    // Mobile drawer opens on mobile menu button click
    fireEvent.click(screen.getByRole('button', { name: /open navigation menu/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('dialog', { name: /lensvault navigation menu/i }),
      ).toBeInTheDocument();
    });
  });

  it('renders Dashboard loading, empty, and error states without fabricating statistics', async () => {
    const spy = vi.spyOn(dashboardHooks, 'useDashboardSummary');

    // Loading state
    spy.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof dashboardHooks.useDashboardSummary>);

    const { unmount } = renderWithProviders(<DashboardView />);
    expect(screen.getByText('Loading recent documents...')).toBeInTheDocument();
    unmount();

    // Error state
    const retryMock = vi.fn();
    spy.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new ClientApiError({ message: 'Backend offline', statusCode: 503 }),
      refetch: retryMock,
    } as unknown as ReturnType<typeof dashboardHooks.useDashboardSummary>);

    const errRender = renderWithProviders(<DashboardView />);
    expect(screen.getByText('Unable to load workspace statistics')).toBeInTheDocument();
    expect(screen.getAllByText('Backend offline').length).toBeGreaterThanOrEqual(1);
    errRender.unmount();

    // Empty state (no fake numbers)
    spy.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof dashboardHooks.useDashboardSummary>);

    renderWithProviders(<DashboardView />);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /welcome back, alice johnson/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('No documents yet')).toBeInTheDocument();
    expect(screen.getByText('No conversations yet')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4);
    spy.mockRestore();
  });

  it('renders all document statuses and excludes deleted documents during search/filter', () => {
    const { unmount } = render(
      <div>
        <DocumentStatusBadge status={DocumentStatus.UPLOADING} />
        <DocumentStatusBadge status={DocumentStatus.UPLOADED} />
        <DocumentStatusBadge status={DocumentStatus.EXTRACTING} />
        <DocumentStatusBadge status={DocumentStatus.EXTRACTED} />
        <DocumentStatusBadge status={DocumentStatus.EXTRACTION_FAILED} />
        <DocumentStatusBadge status={DocumentStatus.CHUNKING} />
        <DocumentStatusBadge status={DocumentStatus.CHUNKED} />
        <DocumentStatusBadge status={DocumentStatus.CHUNKING_FAILED} />
        <DocumentStatusBadge status={DocumentStatus.PROCESSING} />
        <DocumentStatusBadge status={DocumentStatus.READY} />
        <DocumentStatusBadge status={DocumentStatus.FAILED} />
        <DocumentStatusBadge status={DocumentStatus.DELETING} />
        <DocumentStatusBadge status={DocumentStatus.DELETED} />
      </div>,
    );

    expect(screen.getByText('Uploading')).toBeInTheDocument();
    expect(screen.getByText('Uploaded')).toBeInTheDocument();
    expect(screen.getByText('Extracting')).toBeInTheDocument();
    expect(screen.getByText('Extracted')).toBeInTheDocument();
    expect(screen.getByText('Extraction Failed')).toBeInTheDocument();
    expect(screen.getByText('Chunking')).toBeInTheDocument();
    expect(screen.getByText('Chunked')).toBeInTheDocument();
    expect(screen.getByText('Chunking Failed')).toBeInTheDocument();
    expect(screen.getByText('Processing')).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Deleting')).toBeInTheDocument();
    expect(screen.getByText('Deleted')).toBeInTheDocument();
    unmount();

    const filteredAll = filterAndSortDocuments(SAMPLE_DOCS, {
      search: '',
      fileType: 'all',
      status: 'all',
      sort: 'newest',
    });
    expect(filteredAll.map((d) => d.id)).toEqual(['doc-3', 'doc-1']);

    const filteredPdf = filterAndSortDocuments(SAMPLE_DOCS, {
      search: 'security',
      fileType: '.pdf',
      status: DocumentStatus.READY,
      sort: 'title_asc',
    });
    expect(filteredPdf.map((d) => d.id)).toEqual(['doc-1']);
  });

  it('renders DocumentsView empty state and filters interactively', async () => {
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

    renderWithProviders(<DocumentsView />);

    expect(screen.getByRole('heading', { name: 'My Documents' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /upload document/i })[0]).toBeEnabled();
    await waitFor(() => {
      expect(screen.getByText('No documents yet')).toBeInTheDocument();
    });

    const searchInput = screen.getByLabelText('Search documents');
    fireEvent.change(searchInput, { target: { value: 'missing-query' } });
    expect(screen.getByText('No matching documents')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('No documents yet')).toBeInTheDocument();

    render(<DocumentList documents={[]} errorMessage="Network error" />);
    expect(screen.getByText('Unable to load documents')).toBeInTheDocument();
  });

  it('renders ChatView and SettingsView with theme switching and UserMenu logout', async () => {
    vi.mocked(authService.logout).mockResolvedValue({ loggedOut: true });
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

    const chatRender = renderWithProviders(<ChatView />);
    expect(screen.getByRole('heading', { name: 'AI Chat' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('No conversations yet')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /send/i })).toBeDisabled();
    chatRender.unmount();

    const settingsRender = renderWithProviders(
      <>
        <ThemeToggle />
        <UserMenu />
        <SettingsView />
      </>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('Alice Johnson').length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole('radio', { name: /dark/i }));
    expect(mockSetTheme).toHaveBeenCalledWith('dark');

    fireEvent.click(screen.getByRole('button', { name: /toggle color theme/i }));
    expect(mockSetTheme).toHaveBeenCalledWith('dark');

    // UserMenu dropdown displays email, settings link, and triggers logout
    fireEvent.pointerDown(screen.getByRole('button', { name: /open user account menu/i }));

    await waitFor(() => {
      expect(screen.getAllByText('alice@lensvault.dev').length).toBeGreaterThanOrEqual(1);
    });

    const menuItems = screen.getAllByRole('menuitem');
    const logoutItem = menuItems.find((item) => /log out/i.test(item.textContent ?? ''));
    expect(logoutItem).toBeDefined();
    if (logoutItem) {
      fireEvent.click(logoutItem);
    }

    await waitFor(() => {
      expect(authService.logout).toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });

    settingsRender.unmount();
  });
});
