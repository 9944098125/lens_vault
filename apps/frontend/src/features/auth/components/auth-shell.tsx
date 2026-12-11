import { LockKeyhole, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';

interface AuthShellProps {
  title: string;
  description: string;
  children: ReactNode;
}

export function AuthShell({ title, description, children }: AuthShellProps) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col justify-center py-6 sm:py-10">
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-3 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <ShieldCheck className="size-5" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-muted-foreground">LensVault Workspace</p>
      </div>

      <Card className="shadow-sm">
        <CardHeader className="space-y-1">
          <h1 className="text-2xl leading-none font-semibold tracking-tight">{title}</h1>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>

      <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
        <LockKeyhole className="size-3.5" aria-hidden="true" />
        <span>Protected by HTTP-only session cookies and strict user isolation</span>
      </p>
    </div>
  );
}
