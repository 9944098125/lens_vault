import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingState } from '@/components/shared';
import { AuthShell, LoginForm } from '@/features/auth';

export const metadata: Metadata = {
  title: 'Sign in',
};

export default function LoginPage() {
  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to access your private LensVault documents and conversations."
    >
      <Suspense fallback={<LoadingState compact label="Loading sign-in form..." />}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
