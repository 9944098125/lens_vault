'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { MAIN_NAV_ITEMS, type NavItem, SECONDARY_NAV_ITEMS } from './navigation';

interface SidebarNavigationProps {
  collapsed?: boolean;
  onNavigate?: () => void;
}

function isRouteActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinkItem({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
        active
          ? 'bg-sidebar-accent text-sidebar-accent-foreground'
          : 'text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
        collapsed && 'justify-center px-2',
      )}
    >
      <Icon
        className={cn('size-4 shrink-0', active && 'text-sidebar-primary')}
        aria-hidden="true"
      />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
    </Link>
  );

  if (!collapsed) {
    return link;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {item.label}
      </TooltipContent>
    </Tooltip>
  );
}

export function SidebarNavigation({ collapsed = false, onNavigate }: SidebarNavigationProps) {
  const pathname = usePathname();

  return (
    <nav aria-label="Main workspace navigation" className="flex flex-1 flex-col gap-4">
      <div className="space-y-1">
        {!collapsed ? (
          <p className="px-3 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            Workspace
          </p>
        ) : null}
        {MAIN_NAV_ITEMS.map((item) => (
          <NavLinkItem
            key={item.href}
            item={item}
            active={isRouteActive(pathname, item.href)}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        ))}
      </div>

      <Separator className="bg-sidebar-border" />

      <div className="space-y-1">
        {!collapsed ? (
          <p className="px-3 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            Preferences
          </p>
        ) : null}
        {SECONDARY_NAV_ITEMS.map((item) => (
          <NavLinkItem
            key={item.href}
            item={item}
            active={isRouteActive(pathname, item.href)}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </nav>
  );
}
