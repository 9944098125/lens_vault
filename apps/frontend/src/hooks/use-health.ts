'use client';

import { useQuery } from '@tanstack/react-query';
import { getApiHealth } from '@/services';

export const healthQueryKey = ['system', 'health'] as const;

export function useApiHealth() {
  return useQuery({
    queryKey: healthQueryKey,
    queryFn: getApiHealth,
    meta: { silentError: true },
  });
}
