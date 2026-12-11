import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoadingState } from '@/components/shared';
import { AuthShell, SignupForm } from '@/features/auth';

export const metadata: Metadata = {
  title: 'Create account',
};

export default function SignupPage() {
  return (
    <AuthShell
      title="Create your account"
      description="Start managing private documents with verified citations."
    >
      <Suspense fallback={<LoadingState compact label="Loading registration form..." />}>
        <SignupForm />
      </Suspense>
    </AuthShell>
  );
}
