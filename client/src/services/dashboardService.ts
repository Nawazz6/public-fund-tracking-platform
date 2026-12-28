import { apiClient } from '@/services/api';
import type {
  AuditorDashboardData,
  ContractorDashboardData,
  GovernmentDashboardData,
  OfficerDashboardData,
  PlatformDashboardData,
} from '@/types/dashboard';

async function get<T>(name: string): Promise<T> {
  const { data } = await apiClient.get<T>(`/api/v1/dashboard/${name}`);
  return data;
}

/** One endpoint per role. The Server refuses every other role. */
export const dashboardService = {
  government: () => get<GovernmentDashboardData>('government'),
  officer: () => get<OfficerDashboardData>('officer'),
  contractor: () => get<ContractorDashboardData>('contractor'),
  auditor: () => get<AuditorDashboardData>('auditor'),
  platform: () => get<PlatformDashboardData>('platform'),
};
