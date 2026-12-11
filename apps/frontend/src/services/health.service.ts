import type { ApiSuccessResponse, HealthCheckData } from '@lensvault/shared';
import { apiClient } from '@/lib/api-client';

export async function getApiHealth(): Promise<HealthCheckData> {
  const response = await apiClient.get<ApiSuccessResponse<HealthCheckData>>('/health');
  return response.data.data;
}
