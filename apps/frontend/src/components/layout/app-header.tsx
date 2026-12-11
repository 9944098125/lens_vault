'use client';

import { Menu } from 'lucide-react';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { resolvePageTitle } from './navigation';
import { ThemeToggle } from './theme-toggle';
import { UserMenu } from './user-menu';

interface AppHeaderProps {
  onOpenMobileMenu: () => void;
  actions?: ReactNode;
}

export function AppHeader({ onOpenMobileMenu, actions }: AppHeaderProps) {
  const pathname = usePathname();
  const pageTitle = resolvePageTitle(pathname);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="md:hidden"
        >
          <Menu className="size-5" aria-hidden="true" />
        </Button>
        <div className="flex items-center gap-2 text-sm">
          <span className="hidden text-muted-foreground sm:inline">LensVault</span>
          <span className="hidden text-muted-foreground sm:inline" aria-hidden="true">
            /
          </span>
          <span className="truncate font-medium text-foreground">{pageTitle}</span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {actions}
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}
