'use client';

import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { SidebarNavigation } from './sidebar-navigation';

interface MobileSidebarProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function MobileSidebar({ open, onOpenChange }: MobileSidebarProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-label="Mobile navigation drawer"
        className="fixed top-0 left-0 flex h-full w-72 max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-r border-sidebar-border bg-background p-0 text-sidebar-foreground shadow-xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:max-w-72"
      >
        <DialogTitle className="sr-only">LensVault navigation menu</DialogTitle>
        <DialogDescription className="sr-only">
          Navigate between Dashboard, My Documents, AI Chat, and Settings.
        </DialogDescription>

        <div className="flex h-14 items-center border-b border-sidebar-border px-4">
          <Link
            href="/dashboard"
            onClick={() => onOpenChange(false)}
            className="flex items-center gap-2.5 font-semibold tracking-tight text-foreground"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
              <ShieldCheck className="size-4" aria-hidden="true" />
            </span>
            <span className="text-base">LensVault</span>
          </Link>
        </div>

        <div className="flex flex-1 flex-col justify-between overflow-y-auto p-3">
          <SidebarNavigation onNavigate={() => onOpenChange(false)} />
          <div className="mt-6 rounded-lg border border-sidebar-border bg-background/70 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Private Vault</p>
            <p className="mt-0.5 leading-relaxed">Your documents. Your answers. Always grounded.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
