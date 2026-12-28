import type { ComponentType } from 'react';
import { useAuth } from '@/hooks/useAuth';
import type { Role } from '@/lib/roles';
import { AuditorDashboard } from '@/pages/dashboard/AuditorDashboard';
import { ContractorDashboard } from '@/pages/dashboard/ContractorDashboard';
import { GovernmentDashboard } from '@/pages/dashboard/GovernmentDashboard';
import { OfficerDashboard } from '@/pages/dashboard/OfficerDashboard';
import { PlatformDashboard } from '@/pages/dashboard/PlatformDashboard';

const DASHBOARDS: Record<Role, ComponentType> = {
  PLATFORM_ADMIN: PlatformDashboard,
  GOVERNMENT_ADMIN: GovernmentDashboard,
  DEPARTMENT_OFFICER: OfficerDashboard,
  CONTRACTOR: ContractorDashboard,
  AUDITOR: AuditorDashboard,
};

export function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;
  const Dashboard = DASHBOARDS[user.role];
  return <Dashboard />;
}
