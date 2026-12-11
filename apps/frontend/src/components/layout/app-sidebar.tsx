'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Link from 'next/link';
import { BrandLogo } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { SidebarNavigation } from './sidebar-navigation';

interface AppSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function AppSidebar({ collapsed, onToggleCollapse }: AppSidebarProps) {
  return (
    <aside
      aria-label="Application sidebar"
      className={cn(
        'hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex',
        collapsed ? 'w-16' : 'w-64',
      )}
    >
      <div
        className={cn(
          'flex h-14 items-center border-b border-sidebar-border px-3',
          collapsed ? 'justify-center' : 'justify-between',
        )}
      >
        {!collapsed ? (
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 font-semibold tracking-tight text-foreground"
          >
            <BrandLogo size={32} />
            <span className="text-base">LensVault</span>
          </Link>
        ) : null}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
              className="size-8 text-muted-foreground hover:text-foreground"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="size-4" aria-hidden="true" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">
            {collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          </TooltipContent>
        </Tooltip>
      </div>

      <div className="flex flex-1 flex-col justify-between overflow-y-auto p-3">
        <SidebarNavigation collapsed={collapsed} />

        {!collapsed ? (
          <div className="mt-6 rounded-lg border border-sidebar-border bg-background/70 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Private Vault</p>
            <p className="mt-0.5 leading-relaxed">Your documents. Your answers. Always grounded.</p>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
