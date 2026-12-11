import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout';
import { ProtectedRoute } from '@/features/auth';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <ProtectedRoute>
      <AppShell>{children}</AppShell>
    </ProtectedRoute>
  );
}
