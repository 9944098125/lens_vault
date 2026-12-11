'use client';

import { useQuery } from '@tanstack/react-query';
import type { ClientApiError } from '@/lib/api-client';
import { DASHBOARD_API_ENABLED, fetchDashboardSummary } from '../services/dashboard.service';
import type { DashboardSummary } from '../types/dashboard.types';

export const dashboardQueryKeys = {
  all: ['dashboard'] as const,
  summary: () => [...dashboardQueryKeys.all, 'summary'] as const,
};

export function useDashboardSummary() {
  return useQuery<DashboardSummary, ClientApiError>({
    queryKey: dashboardQueryKeys.summary(),
    queryFn: fetchDashboardSummary,
    enabled: DASHBOARD_API_ENABLED,
    meta: { silentError: true },
  });
}
