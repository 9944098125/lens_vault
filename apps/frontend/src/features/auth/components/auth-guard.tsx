'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { LoadingState } from '@/components/shared';
import { useAuth } from '@/hooks/use-auth';

interface RouteGuardProps {
  children: ReactNode;
}

export function getSafeRedirectPath(candidate: string | null): string | null {
  if (
    !candidate ||
    !candidate.startsWith('/') ||
    candidate.startsWith('//') ||
    candidate.includes('\\') ||
    /[\r\n\t\0]/.test(candidate)
  ) {
    return null;
  }
  return candidate;
}

export function ProtectedRoute({ children }: RouteGuardProps) {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      const fullPath = pathname ? `${pathname}${search}` : '';
      const target = fullPath ? `/login?next=${encodeURIComponent(fullPath)}` : '/login';
      router.replace(target);
    }
  }, [isAuthenticated, isLoading, pathname, router]);

  if (isLoading) {
    return <LoadingState label="Verifying your session..." />;
  }

  if (!isAuthenticated) {
    return <LoadingState label="Redirecting to sign in..." />;
  }

  return <>{children}</>;
}

export function GuestOnlyRoute({ children }: RouteGuardProps) {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      const nextParam =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('next')
          : null;
      const target = getSafeRedirectPath(nextParam) ?? '/dashboard';
      router.replace(target);
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading) {
    return <LoadingState label="Checking session..." />;
  }

  if (isAuthenticated) {
    return <LoadingState label="Redirecting to dashboard..." />;
  }

  return <>{children}</>;
}
