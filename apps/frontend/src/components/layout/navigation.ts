import {
  FileText,
  LayoutDashboard,
  MessageSquareQuote,
  Settings,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export const MAIN_NAV_ITEMS: readonly NavItem[] = [
  {
    label: 'Dashboard',
    href: '/dashboard',
    icon: LayoutDashboard,
  },
  {
    label: 'My Documents',
    href: '/documents',
    icon: FileText,
  },
  {
    label: 'AI Chat',
    href: '/chat',
    icon: MessageSquareQuote,
  },
] as const;

export const SECONDARY_NAV_ITEMS: readonly NavItem[] = [
  {
    label: 'Settings',
    href: '/settings',
    icon: Settings,
  },
] as const;

export const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/documents': 'My Documents',
  '/chat': 'AI Chat',
  '/settings': 'Settings',
};

export function resolvePageTitle(pathname: string): string {
  const exact = ROUTE_TITLES[pathname];
  if (exact) return exact;

  const match = Object.entries(ROUTE_TITLES).find(([route]) => pathname.startsWith(`${route}/`));
  return match ? match[1] : 'Workspace';
}
