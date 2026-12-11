import type { ReactNode } from 'react';
import { PublicShell } from '@/components/layout';
import { GuestOnlyRoute } from '@/features/auth';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <PublicShell>
      <GuestOnlyRoute>{children}</GuestOnlyRoute>
    </PublicShell>
  );
}
