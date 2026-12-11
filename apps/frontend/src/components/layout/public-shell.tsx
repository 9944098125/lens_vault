'use client';

import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useContext, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { AuthContext } from '@/providers/auth-provider';
import { Footer } from './footer';
import { ThemeToggle } from './theme-toggle';

export function PublicHeader() {
  const auth = useContext(AuthContext);

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2 font-semibold tracking-tight text-foreground"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </span>
          <span>LensVault</span>
        </Link>

        <nav aria-label="Public navigation" className="flex items-center gap-2">
          {auth && !auth.isLoading ? (
            auth.isAuthenticated ? (
              <Button asChild size="sm">
                <Link href="/dashboard">Open Dashboard</Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/login">Sign in</Link>
                </Button>
                <Button asChild size="sm">
                  <Link href="/signup">Get started</Link>
                </Button>
              </>
            )
          ) : null}
          <ThemeToggle />
        </nav>
      </div>
    </header>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <PublicHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <Footer />
    </div>
  );
}
