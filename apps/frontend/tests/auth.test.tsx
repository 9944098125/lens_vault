import type { AuthenticatedUser } from '@lensvault/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardLayout from '@/app/(dashboard)/layout';
import DashboardPage from '@/app/(dashboard)/dashboard/page';
import { GuestOnlyRoute, LoginForm, ProtectedRoute, SignupForm } from '@/features/auth';
import { markSessionActive } from '@/features/auth/hooks/use-auth-queries';
import * as conversationsService from '@/features/conversations/services/conversations.service';
import * as documentsService from '@/features/documents/services/documents.service';
import { SettingsView } from '@/features/settings';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ClientApiError } from '@/lib/api-client';
import { AuthProvider } from '@/providers/auth-provider';
import * as authService from '@/services/auth.service';
import * as cloudinaryService from '@/services/cloudinary.service';

const mockReplace = vi.fn();
let mockPathname = '/dashboard';
let mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: vi.fn(),
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

vi.mock('@/services/auth.service', () => ({
  signup: vi.fn(),
  login: vi.fn(),
  getCurrentUser: vi.fn(),
  refreshSession: vi.fn(),
  logout: vi.fn(),
  logoutAll: vi.fn(),
}));

vi.mock('@/services/cloudinary.service', () => ({
  uploadImageToCloudinary: vi.fn(),
  validateAvatarImageFile: vi.fn(() => null),
}));

const SAMPLE_USER: AuthenticatedUser = {
  id: '65f1a2b3c4d5e6f7a8b9c0d1',
  name: 'John Doe',
  email: 'john@example.com',
  avatar: null,
  isEmailVerified: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
};

function renderWithAuth(ui: ReactNode) {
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

describe('Frontend Authentication & Route Protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockPathname = '/dashboard';
    mockSearchParams = new URLSearchParams();
  });

  it('validates signup form fields, toggles password visibility, and submits successfully', async () => {
    vi.mocked(authService.getCurrentUser).mockRejectedValue(
      new ClientApiError({ message: 'Authentication required', statusCode: 401 }),
    );
    let resolveSignup: (user: AuthenticatedUser) => void = () => undefined;
    vi.mocked(authService.signup).mockImplementation(
      () =>
        new Promise<AuthenticatedUser>((resolve) => {
          resolveSignup = resolve;
        }),
    );

    renderWithAuth(<SignupForm />);

    // Validation errors on empty submit
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    await waitFor(() => {
      expect(screen.getByText(/name must be at least 2 characters/i)).toBeInTheDocument();
      expect(screen.getByText(/please enter a valid email address/i)).toBeInTheDocument();
    });

    // Password visibility toggle
    const passwordInput = screen.getByLabelText(/^password$/i, {
      selector: 'input',
    }) as HTMLInputElement;
    expect(passwordInput.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: /show password/i }));
    expect(passwordInput.type).toBe('text');

    // Fill valid values and submit -> loading state -> redirect
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'John Doe' } });
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'john@example.com' } });
    fireEvent.change(passwordInput, { target: { value: 'SecurePassword123!' } });
    fireEvent.change(screen.getByLabelText(/^confirm password$/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /creating account/i })).toBeDisabled();
    });

    resolveSignup(SAMPLE_USER);

    await waitFor(() => {
      expect(authService.signup).toHaveBeenCalledWith({
        name: 'John Doe',
        email: 'john@example.com',
        password: 'SecurePassword123!',
      });
      expect(mockReplace).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('validates login form, shows API errors on invalid login, and navigates on success', async () => {
    mockSearchParams = new URLSearchParams('next=/documents');
    vi.mocked(authService.getCurrentUser).mockRejectedValue(
      new ClientApiError({ message: 'Authentication required', statusCode: 401 }),
    );
    vi.mocked(authService.login).mockRejectedValueOnce(
      new ClientApiError({ message: 'Invalid email or password', statusCode: 401 }),
    );

    renderWithAuth(<LoginForm />);

    // Validation error on empty submit
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => {
      expect(screen.getByText(/please enter a valid email address/i)).toBeInTheDocument();
      expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    });

    // API error message shown
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'john@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password$/i, { selector: 'input' }), {
      target: { value: 'WrongPassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText(/invalid email or password/i)).toBeInTheDocument();
    });

    // Successful login redirects to intended path
    vi.mocked(authService.login).mockResolvedValueOnce(SAMPLE_USER);
    fireEvent.change(screen.getByLabelText(/^password$/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/documents');
    });
  });

  it('redirects unauthenticated users from protected routes and redirects authenticated users from guest routes', async () => {
    vi.mocked(authService.getCurrentUser).mockRejectedValueOnce(
      new ClientApiError({ message: 'Authentication required', statusCode: 401 }),
    );

    renderWithAuth(
      <ProtectedRoute>
        <div>Secret Dashboard</div>
      </ProtectedRoute>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fdashboard');
    });
    expect(screen.queryByText('Secret Dashboard')).not.toBeInTheDocument();

    mockReplace.mockClear();
    window.history.pushState({}, '', '/login?next=/documents');
    vi.mocked(authService.getCurrentUser).mockResolvedValueOnce(SAMPLE_USER);

    renderWithAuth(
      <GuestOnlyRoute>
        <div>Guest Login</div>
      </GuestOnlyRoute>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/documents');
    });
    window.history.pushState({}, '', '/');
  });

  it('renders authenticated dashboard inside layout shell and handles logout cleanly', async () => {
    vi.mocked(authService.getCurrentUser).mockResolvedValue(SAMPLE_USER);
    vi.mocked(authService.logout).mockResolvedValue({ loggedOut: true });
    const listDocsSpy = vi.spyOn(documentsService, 'listDocuments').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 100,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    const listConvsSpy = vi.spyOn(conversationsService, 'listConversations').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 100,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    try {
      renderWithAuth(
        <DashboardLayout>
          <DashboardPage />
        </DashboardLayout>,
      );

      await waitFor(() => {
        expect(
          screen.getByRole('heading', { name: /welcome back, john doe/i }),
        ).toBeInTheDocument();
        expect(screen.getByText('No documents yet')).toBeInTheDocument();
      });

      renderWithAuth(<SettingsView />);
      fireEvent.click(screen.getByRole('button', { name: /^log out$/i }));

      await waitFor(() => {
        expect(authService.logout).toHaveBeenCalledTimes(1);
        expect(mockReplace).toHaveBeenCalledWith('/login');
      });
    } finally {
      listDocsSpy.mockRestore();
      listConvsSpy.mockRestore();
    }
  });

  it('does not call /auth/me on /login or /signup when no session exists, but verifies when a session hint is present', async () => {
    mockPathname = '/login';
    renderWithAuth(
      <GuestOnlyRoute>
        <LoginForm />
      </GuestOnlyRoute>,
    );

    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument();
    expect(screen.queryByText(/checking session/i)).not.toBeInTheDocument();
    expect(authService.getCurrentUser).not.toHaveBeenCalled();
    cleanup();

    mockPathname = '/signup';
    renderWithAuth(
      <GuestOnlyRoute>
        <SignupForm />
      </GuestOnlyRoute>,
    );

    expect(screen.getByRole('button', { name: /create account/i })).toBeInTheDocument();
    expect(authService.getCurrentUser).not.toHaveBeenCalled();
    cleanup();

    // When a logged-in session hint exists, visiting /login verifies /auth/me and redirects.
    markSessionActive();
    mockPathname = '/login';
    vi.mocked(authService.getCurrentUser).mockResolvedValueOnce(SAMPLE_USER);

    renderWithAuth(
      <GuestOnlyRoute>
        <LoginForm />
      </GuestOnlyRoute>,
    );

    await waitFor(() => {
      expect(authService.getCurrentUser).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/dashboard');
    });
  });

  it('uploads profile image to Cloudinary and submits the returned avatar URL on signup', async () => {
    const uploadedUrl = 'https://res.cloudinary.com/dakda5ni3/image/upload/v1/profile.png';
    vi.mocked(cloudinaryService.uploadImageToCloudinary).mockResolvedValueOnce(uploadedUrl);
    vi.mocked(authService.signup).mockResolvedValueOnce({
      ...SAMPLE_USER,
      avatar: uploadedUrl,
    });

    mockPathname = '/signup';
    const { container } = renderWithAuth(<SignupForm />);

    const fileInput = container.querySelector('#signup-avatar') as HTMLInputElement;
    const avatarFile = new File(['png-bytes'], 'profile.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [avatarFile] } });

    await waitFor(() => {
      expect(cloudinaryService.uploadImageToCloudinary).toHaveBeenCalledWith(avatarFile);
      expect(screen.getByRole('button', { name: /change photo/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'John Doe' } });
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'john@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password$/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });
    fireEvent.change(screen.getByLabelText(/^confirm password$/i, { selector: 'input' }), {
      target: { value: 'SecurePassword123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(authService.signup).toHaveBeenCalledWith({
        name: 'John Doe',
        email: 'john@example.com',
        password: 'SecurePassword123!',
        avatar: uploadedUrl,
      });
    });
  });
});
