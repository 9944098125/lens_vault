'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useContext } from 'react';
import { Button } from '@/components/ui/button';
import { AuthContext } from '@/providers/auth-provider';

export function HomeAuthActions() {
  const auth = useContext(AuthContext);

  if (auth?.isAuthenticated) {
    return (
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button asChild>
          <Link href="/dashboard">
            Open Dashboard
            <ArrowRight className="ml-2 size-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3 pt-1">
      <Button asChild>
        <Link href="/signup">
          Create account
          <ArrowRight className="ml-2 size-4" aria-hidden="true" />
        </Link>
      </Button>
      <Button asChild variant="outline">
        <Link href="/login">Sign in</Link>
      </Button>
    </div>
  );
}
