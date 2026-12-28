import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgressChart } from '@/components/charts/ProgressChart';
import { Toaster } from '@/components/ui/toaster';
import { AuthProvider } from '@/contexts/AuthProvider';
import { NotificationProvider } from '@/contexts/NotificationProvider';
import type { Role } from '@/lib/roles';
import { showToast } from '@/lib/toast';
import { DashboardPage } from '@/pages/dashboard/DashboardPage';
import { ProjectRiskSummary } from '@/pages/projects/ProjectRiskSummary';
import { aiRiskService } from '@/services/aiRiskService';
import { dashboardService } from '@/services/dashboardService';
import { notificationService } from '@/services/notificationService';
import type { AIFlagSummary } from '@/types/aiRisk';
import type {
  DashboardMilestone,
  DashboardRelease,
  GovernmentDashboardData,
  GovernmentProject,
} from '@/types/dashboard';

const project: GovernmentProject = {
  id: 'p1',
  project_code: 'PRJ-1',
  name: 'Road fix',
  status: 'Active',
  currency: 'INR',
  total_budget: '1000000.00',
  released_amount: '49000.00',
  financial_utilization_pct: 4.9,
  physical_progress_pct: 50,
  overdue_milestone_count: 0,
  latest_risk_score: null,
  active_flag_count: 0,
  highest_active_score: null,
  highest_active_severity: null,
};

const release: DashboardRelease = {
  id: 'r1',
  project_id: 'p1',
  project_name: 'Road fix',
  milestone_id: 'm1',
  milestone_name: 'Fix half',
  currency: 'INR',
  requested_amount: '5000.00',
  status: 'Pending Admin Decision',
  contractor_name: 'Apex Infra',
  officer_recommendation: 'Recommended',
  rejection_reason: null,
  created_at: '2026-12-27T10:00:00Z',
};

const milestone: DashboardMilestone = {
  id: 'm1',
  name: 'Fix half',
  project_id: 'p1',
  project_name: 'Road fix',
  due_date: '2026-12-28',
  status: 'Active',
  days_overdue: 0,
};

const government: GovernmentDashboardData = {
  active_project_count: 1,
  pending_approval_count: 0,
  active_flag_count: 0,
  overdue_milestone_count: 0,
  open_escalation_count: 0,
  totals: [],
  projects: [project],
  pending_approvals: [],
  overdue_milestones: [],
};

const flag: AIFlagSummary = {
  id: 'f1',
  on_chain_id: 1,
  risk_score: 70,
  anomaly_types: ['AI-CAP-01'],
  contributing_factors: [
    {
      capability: 'AI-CAP-01',
      name: 'Financial-Physical Mismatch',
      severity: 'HIGH',
      metric_observed: '',
      narrative: '',
    },
  ],
  status: 'Open',
  created_at: '2026-12-27T10:00:00Z',
  project: { id: 'p1', project_code: 'PRJ-1', name: 'Road fix', status: 'Active' },
};

function renderFor(role: Role) {
  return render(
    <AuthProvider
      initialUser={{
        id: 'u1',
        email: 'user@example.gov',
        full_name: 'Test User',
        role,
        wallet_address: null,
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      }}
    >
      <MemoryRouter>
        <NotificationProvider>
          <DashboardPage />
        </NotificationProvider>
      </MemoryRouter>
    </AuthProvider>,
  );
}

describe('role dashboards', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(notificationService, 'unreadCount').mockResolvedValue(0);
    vi.spyOn(notificationService, 'list').mockResolvedValue({
      items: [],
      total: 0,
      unread_count: 0,
      page: 1,
      limit: 20,
    });
  });

  it('shows a loading state, then an error that can be retried', async () => {
    const load = vi
      .spyOn(dashboardService, 'government')
      .mockRejectedValueOnce(new Error('Server is down.'))
      .mockResolvedValueOnce(government);
    renderFor('GOVERNMENT_ADMIN');
    expect(screen.getByRole('status', { name: 'Loading dashboard' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Nothing to approve')).toBeInTheDocument();
    expect(screen.getByText('No open AI flags')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('puts the riskiest project first and shows the disclaimer for the Government Admin', async () => {
    vi.spyOn(dashboardService, 'government').mockResolvedValue({
      ...government,
      active_flag_count: 3,
      pending_approval_count: 1,
      totals: [
        {
          currency: 'INR',
          total_budget: '1000000.00',
          allocated_budget: '50000.00',
          released_amount: '49000.00',
        },
      ],
      pending_approvals: [release],
      projects: [
        { ...project, active_flag_count: 1, highest_active_score: 66 },
        {
          ...project,
          id: 'p2',
          name: 'Neon Road',
          active_flag_count: 2,
          highest_active_score: 92,
          highest_active_severity: 'HIGH',
        },
      ],
    });
    renderFor('GOVERNMENT_ADMIN');
    expect(await screen.findByText(/do not establish fraud/)).toBeInTheDocument();
    const details = screen.getAllByText(/highest score/).map((node) => node.textContent);
    expect(details).toEqual(['2 open flags · highest score 92', '1 open flag · highest score 66']);
    expect(screen.getByText('High risk')).toBeInTheDocument();
    expect(screen.getByText('₹1,000')).toBeInTheDocument();
    expect(screen.getByText('₹9,50,000')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review: Fix half' })).toHaveAttribute(
      'href',
      '/releases/review',
    );
  });

  it('shows the Officer what to verify and what is late', async () => {
    vi.spyOn(dashboardService, 'officer').mockResolvedValue({
      active_project_count: 1,
      pending_verification_count: 1,
      due_soon_count: 1,
      overdue_milestone_count: 1,
      projects: [project],
      pending_verifications: [{ ...release, status: 'Pending' }],
      due_soon_milestones: [milestone],
      overdue_milestones: [{ ...milestone, id: 'm2', status: 'Missed/Overdue', days_overdue: 1 }],
    });
    renderFor('DEPARTMENT_OFFICER');
    expect(await screen.findByRole('link', { name: 'Verify: Fix half' })).toBeInTheDocument();
    expect(screen.getByText('Due today')).toBeInTheDocument();
    expect(screen.getByText('1 day late')).toBeInTheDocument();
    expect(screen.queryByText(/AI/)).not.toBeInTheDocument();
  });

  it('lets the Contractor restart a rejected request with its milestone chosen', async () => {
    vi.spyOn(dashboardService, 'contractor').mockResolvedValue({
      in_progress_count: 0,
      approved_count: 0,
      rejected_count: 1,
      open_milestone_count: 1,
      recent_releases: [],
      releases_to_fix: [{ ...release, status: 'Rejected', rejection_reason: 'Blurry invoice' }],
      open_milestones: [milestone],
    });
    renderFor('CONTRACTOR');
    expect(await screen.findByText('Reason: Blurry invoice')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New request: Fix half' })).toHaveAttribute(
      'href',
      '/releases/submit?projectId=p1&milestoneId=m1',
    );
    expect(await screen.findByText('No notifications yet')).toBeInTheDocument();
  });

  it('gives the Auditor flags with a level, a reason and the disclaimer', async () => {
    vi.spyOn(dashboardService, 'auditor').mockResolvedValue({
      active_flag_count: 1,
      open_escalation_count: 0,
      finding_count: 0,
      severity: { low: 0, medium: 0, high: 1 },
      flags: [flag],
      escalations: [],
      findings: [],
    });
    renderFor('AUDITOR');
    expect(await screen.findByText(/Financial-Physical Mismatch/)).toBeInTheDocument();
    expect(screen.getByText(/do not establish fraud/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Road fix' })).toHaveAttribute(
      'href',
      '/auditor/investigate/f1',
    );
    expect(screen.getByText('No escalations to review')).toBeInTheDocument();
  });

  it('tells the Platform Admin which part of the system is down', async () => {
    vi.spyOn(dashboardService, 'platform').mockResolvedValue({
      user_count: 5,
      active_user_count: 4,
      project_count: 2,
      roles: [{ role: 'AUDITOR', active: 1, inactive: 0 }],
      system: { database: true, blockchain: false, ai_model: true },
    });
    renderFor('PLATFORM_ADMIN');
    expect(await screen.findByText(/Not connected. Approvals/)).toBeInTheDocument();
    expect(screen.getByText('Loaded')).toBeInTheDocument();
  });
});

describe('shared dashboard parts', () => {
  it('gives the chart numbers as text and as a table', () => {
    render(
      <ProgressChart
        points={[
          { at: '2026-12-26T00:00:00Z', financial_pct: 0, physical_pct: 0 },
          { at: '2026-12-28T00:00:00Z', financial_pct: 4.9, physical_pct: 50 },
        ]}
      />,
    );
    const table = screen.getByRole('table', { hidden: true });
    expect(within(table).getAllByRole('row', { hidden: true })).toHaveLength(3);
    expect(screen.getAllByText('4.9%')).toHaveLength(2);
  });

  it('explains an empty chart instead of drawing a flat line', () => {
    render(
      <ProgressChart
        points={[{ at: '2026-12-26T00:00:00Z', financial_pct: 0, physical_pct: 0 }]}
      />,
    );
    expect(screen.getByText(/The chart starts when/)).toBeInTheDocument();
  });

  it('shows a pop-up message that can be dismissed', async () => {
    render(<Toaster />);
    showToast('Project details updated.');
    expect(await screen.findByText('Project details updated.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(screen.queryByText('Project details updated.')).not.toBeInTheDocument();
  });

  it('counts a project’s flags by status and links only the Auditor to one', async () => {
    vi.spyOn(aiRiskService, 'listFlags').mockResolvedValue({
      items: [flag, { ...flag, id: 'f2', risk_score: 66, status: 'Under Review' }],
      total: 2,
      page: 1,
      limit: 100,
      disclaimer: '',
    });
    const { rerender } = render(
      <MemoryRouter>
        <ProjectRiskSummary projectId="p1" canInvestigate={false} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('img', { name: 'Risk score 70 out of 100' })).toBeVisible();
    expect(screen.getByText(/do not establish fraud/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <ProjectRiskSummary projectId="p1" canInvestigate />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('link', { name: 'View highest flag' })).toBeInTheDocument();
  });
});
