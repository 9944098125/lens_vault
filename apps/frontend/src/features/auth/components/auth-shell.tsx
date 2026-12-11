import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/shared';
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
        <BrandLogo size={44} className="mb-3 rounded-xl shadow-sm" />
        <p className="text-sm font-medium text-muted-foreground">LensVault Workspace</p>
      </div>

      <Card className="shadow-sm">
        <CardHeader className="space-y-1">
          <h1 className="text-2xl leading-none font-semibold tracking-tight">{title}</h1>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </div>
  );
}
