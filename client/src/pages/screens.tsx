import { ScreenPlaceholder } from '@/components/shared/ScreenPlaceholder';
import { useAuth } from '@/hooks/useAuth';
import type { Role } from '@/lib/roles';

const DASHBOARDS: Record<Role, { screen: string; title: string; description: string }> = {
  PLATFORM_ADMIN: {
    screen: 'ADMIN-01',
    title: 'Platform overview',
    description: 'User accounts, role assignments and platform health.',
  },
  GOVERNMENT_ADMIN: {
    screen: 'DASH-GA',
    title: 'Portfolio overview',
    description: 'Budget allocated against funds released, projects at risk and pending approvals.',
  },
  DEPARTMENT_OFFICER: {
    screen: 'DASH-OFF',
    title: 'Verification queue',
    description: 'Milestones awaiting verification and the physical progress of assigned projects.',
  },
  CONTRACTOR: {
    screen: 'DASH-CON',
    title: 'My projects',
    description: 'Assigned milestones and the status of each fund release request.',
  },
  AUDITOR: {
    screen: 'DASH-AUD',
    title: 'Audit workload',
    description: 'AI-flagged anomalies, escalations from Government Admins and recorded findings.',
  },
};

export function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;
  const { screen, title, description } = DASHBOARDS[user.role];
  return <ScreenPlaceholder screen={screen} title={title} description={description} phase={16} />;
}

export function SettingsPage() {
  return (
    <ScreenPlaceholder
      screen="ADMIN-03"
      title="System settings"
      description="Platform-wide configuration."
      phase={16}
    />
  );
}
