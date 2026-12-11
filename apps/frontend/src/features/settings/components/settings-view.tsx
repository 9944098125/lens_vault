'use client';

import { Laptop, LogOut, Moon, ShieldAlert, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { UserAvatar } from '@/components/layout';
import { ConfirmDialog, PageHeader } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Laptop },
] as const;

export function SettingsView() {
  const { user, logout, logoutAll } = useAuth();
  const { theme, setTheme } = useTheme();
  const router = useRouter();
  const [confirmLogoutAllOpen, setConfirmLogoutAllOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<'logout' | 'logout-all' | null>(null);

  const handleLogout = async () => {
    setBusyAction('logout');
    try {
      await logout();
      toast.success('Signed out');
      router.replace('/login');
    } catch {
      toast.error('Failed to sign out');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogoutAll = async () => {
    setBusyAction('logout-all');
    try {
      await logoutAll();
      setConfirmLogoutAllOpen(false);
      toast.success('Signed out from all active sessions');
      router.replace('/login');
    } catch {
      toast.error('Failed to revoke all sessions');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="View your account profile, customize theme preferences, and manage active sessions."
      />

      {/* Profile Section */}
      <Card className="shadow-xs">
        <CardHeader>
          <CardTitle className="text-base">Profile</CardTitle>
          <CardDescription>
            Authenticated account details retrieved from your active session.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <UserAvatar name={user?.name} src={user?.avatar} className="size-14 text-base" />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-semibold text-foreground">{user?.name ?? '—'}</p>
                <Badge variant="secondary">{user?.isActive ? 'Active Account' : 'Inactive'}</Badge>
              </div>
              <p className="truncate text-sm text-muted-foreground">{user?.email ?? '—'}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Profile editing is not available yet and will be added when user management endpoints
            are introduced.
          </p>
        </CardContent>
      </Card>

      {/* Appearance Section */}
      <Card className="shadow-xs">
        <CardHeader>
          <CardTitle className="text-base">Appearance</CardTitle>
          <CardDescription>
            Choose how LensVault looks across your workspace. Light mode is the default.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div
            className="grid gap-3 sm:grid-cols-3"
            role="radiogroup"
            aria-label="Theme preference"
          >
            {THEME_OPTIONS.map((option) => {
              const Icon = option.icon;
              const selected = theme === option.value;
              return (
                <Button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  variant={selected ? 'default' : 'outline'}
                  onClick={() => setTheme(option.value)}
                  className={cn('justify-start gap-2.5')}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  <span>{option.label}</span>
                </Button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Account & Session Security */}
      <Card className="shadow-xs">
        <CardHeader>
          <CardTitle className="text-base">Account &amp; Sessions</CardTitle>
          <CardDescription>
            Sign out of this browser or revoke all active refresh sessions across every device.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={handleLogout}
            disabled={busyAction !== null}
          >
            <LogOut className="mr-2 size-4" aria-hidden="true" />
            {busyAction === 'logout' ? 'Signing out...' : 'Log out'}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => setConfirmLogoutAllOpen(true)}
            disabled={busyAction !== null}
          >
            <ShieldAlert className="mr-2 size-4" aria-hidden="true" />
            Log out from all sessions
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmLogoutAllOpen}
        onOpenChange={setConfirmLogoutAllOpen}
        title="Sign out from all sessions?"
        description="This immediately revokes every active refresh session associated with your account, including this browser."
        confirmLabel="Revoke all sessions"
        variant="destructive"
        isLoading={busyAction === 'logout-all'}
        onConfirm={handleLogoutAll}
      />
    </div>
  );
}
