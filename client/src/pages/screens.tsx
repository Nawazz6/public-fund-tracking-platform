import { Link, useParams } from 'react-router-dom';
import { useRole } from '@/hooks/useRole';
import { ScreenPlaceholder } from '@/components/shared/ScreenPlaceholder';
import { Button } from '@/components/ui/button';
import type { Role } from '@/lib/roles';

const DASHBOARDS: Record<Role, { screen: string; title: string; description: string }> = {
  platform_admin: {
    screen: 'ADMIN-01',
    title: 'Platform overview',
    description: 'User accounts, role assignments and platform health.',
  },
  government_admin: {
    screen: 'DASH-GA',
    title: 'Portfolio overview',
    description: 'Budget allocated against funds released, projects at risk and pending approvals.',
  },
  department_officer: {
    screen: 'DASH-OFF',
    title: 'Verification queue',
    description: 'Milestones awaiting verification and the physical progress of assigned projects.',
  },
  contractor: {
    screen: 'DASH-CON',
    title: 'My projects',
    description: 'Assigned milestones and the status of each fund release request.',
  },
  auditor: {
    screen: 'DASH-AUD',
    title: 'Audit workload',
    description: 'AI-flagged anomalies, escalations from Government Admins and recorded findings.',
  },
};

export function DashboardPage() {
  const { role } = useRole();
  const { screen, title, description } = DASHBOARDS[role];
  return <ScreenPlaceholder screen={screen} title={title} description={description} phase={16} />;
}

export function ProjectListPage() {
  return (
    <ScreenPlaceholder
      screen="PROJ-01"
      title="Projects"
      description="Filter and open infrastructure projects you have access to."
      phase={8}
    />
  );
}

export function ProjectCreatePage() {
  return (
    <ScreenPlaceholder
      screen="PROJ-03"
      title="New project"
      description="Set up a project with its details, budget and assigned officer."
      phase={8}
    />
  );
}

export function ProjectManagePage() {
  const { id } = useParams();
  return (
    <ScreenPlaceholder
      screen={`PROJ-02 / ${id ?? ''}`}
      title="Project details"
      description="Overview, milestones, finances and the blockchain audit trail for one project."
      phase={8}
    />
  );
}

export function FundSubmitPage() {
  return (
    <ScreenPlaceholder
      screen="FUND-01"
      title="Fund release request"
      description="Request funds against a milestone and attach evidence, signed with your wallet."
      phase={10}
    />
  );
}

export function FundReviewPage() {
  return (
    <ScreenPlaceholder
      screen="FUND-02"
      title="Fund release review"
      description="Review contractor requests, officer verification and evidence before a decision."
      phase={10}
    />
  );
}

export function AuditorQueuePage() {
  return (
    <ScreenPlaceholder
      screen="RISK-01"
      title="Risk queue"
      description="AI-flagged anomalies and Government Admin escalations, ordered by risk score."
      phase={14}
    />
  );
}

export function InvestigationPage() {
  const { flagId } = useParams();
  return (
    <ScreenPlaceholder
      screen={`RISK-01 / ${flagId ?? ''}`}
      title="Investigation"
      description="Contributing factors, evidence and audit trail for one flagged case."
      phase={14}
    />
  );
}

export function EscalationsPage() {
  return (
    <ScreenPlaceholder
      screen="RISK-02"
      title="Escalations"
      description="Concerns you have formally escalated to an Auditor."
      phase={14}
    />
  );
}

export function NotificationsPage() {
  return (
    <ScreenPlaceholder
      screen="NOTIF-01"
      title="Notifications"
      description="Approvals, rejections, flags, overdue milestones and escalations addressed to you."
      phase={12}
    />
  );
}

export function UsersPage() {
  return (
    <ScreenPlaceholder
      screen="ADMIN-02"
      title="Users"
      description="Create accounts, assign roles and deactivate users."
      phase={4}
    />
  );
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

export function PublicProjectPage() {
  const { id } = useParams();
  return (
    <div className="flex flex-col gap-8 py-10">
      <ScreenPlaceholder
        screen={`PUB-02 / ${id ?? ''}`}
        title="Project summary"
        description="Budget, funds released, physical progress and public milestones."
        phase={15}
      />
      <Button variant="link" asChild className="self-start">
        <Link to="/">Back to all projects</Link>
      </Button>
    </div>
  );
}
