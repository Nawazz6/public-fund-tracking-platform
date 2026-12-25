import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import type { Role } from '@/lib/roles';
import { ProjectCreatePage } from '@/pages/projects/ProjectCreatePage';
import { ProjectListPage } from '@/pages/projects/ProjectListPage';
import { ProjectManagePage } from '@/pages/projects/ProjectManagePage';
import { auditTrailService } from '@/services/auditTrailService';
import { projectService } from '@/services/projectService';
import type { AuthUser } from '@/types/auth';
import type { Project } from '@/types/project';

function makeUser(role: Role): AuthUser {
  return {
    id: '00000000-0000-0000-0000-000000000010',
    email: `${role.toLowerCase()}@publicfunds.gov`,
    full_name: `Demo ${role}`,
    role,
    wallet_address: null,
    is_active: true,
    created_at: '2026-12-25T10:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
  };
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    on_chain_id: 7,
    project_code: 'PRJ-RD-101',
    name: 'East Ring Road Upgrade',
    description: 'Four-lane resurfacing and stormwater drainage upgrade along East Ring Road.',
    category: 'Roads',
    region_district: 'Pune District',
    total_budget: '1000000.00',
    allocated_budget: '600000.00',
    disbursed_amount: '250000.00',
    approved_released_amount: '250000.00',
    financial_utilization_pct: 25,
    physical_progress_pct: 40,
    start_date: '2026-01-15',
    expected_end_date: '2026-12-31',
    status: 'Active',
    assigned_officer_id: '22222222-2222-2222-2222-222222222222',
    assigned_officer: {
      id: '22222222-2222-2222-2222-222222222222',
      full_name: 'Rajesh Sharma',
      email: 'officer@publicfunds.gov',
    },
    created_by: '00000000-0000-0000-0000-000000000010',
    creator: {
      id: '00000000-0000-0000-0000-000000000010',
      full_name: 'Meera Patel',
      email: 'gov@publicfunds.gov',
    },
    milestone_count: 2,
    completed_milestone_count: 1,
    overdue_milestone_count: 0,
    pending_release_count: 0,
    latest_tx_hash: null,
    created_at: '2026-12-25T10:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
    ...overrides,
  };
}

function renderRoutes(initialEntry: string, role: Role) {
  return render(
    <ThemeProvider>
      <AuthProvider initialUser={makeUser(role)}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/projects" element={<ProjectListPage />} />
            <Route path="/projects/new" element={<ProjectCreatePage />} />
            <Route path="/projects/:id/manage" element={<ProjectManagePage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('Phase 8 project management pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders project list metrics and hides New project for Auditors', async () => {
    vi.spyOn(projectService, 'list').mockResolvedValue({
      items: [makeProject()],
      total: 1,
      page: 1,
      page_size: 15,
    });

    renderRoutes('/projects', 'AUDITOR');

    expect(await screen.findByText('East Ring Road Upgrade')).toBeInTheDocument();
    expect(screen.getByText('PRJ-RD-101 · #7')).toBeInTheDocument();
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
    expect(screen.getByText('Rajesh Sharma')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New project' })).not.toBeInTheDocument();
  });

  it('validates project creation form fields across both steps and navigates on submit', async () => {
    const createdProject = makeProject({
      id: '33333333-3333-3333-3333-333333333333',
      status: 'Draft',
      allocated_budget: '0.00',
      assigned_officer_id: null,
      assigned_officer: null,
      latest_tx_hash: '0x' + 'ab'.repeat(32),
    });
    const createSpy = vi.spyOn(projectService, 'create').mockResolvedValue(createdProject);
    vi.spyOn(projectService, 'get').mockResolvedValue(createdProject);

    renderRoutes('/projects/new', 'GOVERNMENT_ADMIN');

    // Step 1 empty submit shows client validation errors and stays on Step 1
    fireEvent.click(screen.getByRole('button', { name: 'Continue to budget' }));
    expect(await screen.findByText('Project name must be at least 3 characters.')).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();

    // Fill Step 1 validly and advance
    fireEvent.change(screen.getByLabelText('Project name'), {
      target: { value: 'East Ring Road Upgrade' },
    });
    fireEvent.change(screen.getByLabelText('Region / district'), {
      target: { value: 'Pune District' },
    });
    fireEvent.change(screen.getByLabelText('Scope description'), {
      target: { value: 'Four-lane resurfacing and stormwater drainage upgrade along East Ring Road.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to budget' }));

    expect(await screen.findByLabelText('Total approved budget (USD)')).toBeInTheDocument();

    // Step 2 invalid date range blocks submission
    fireEvent.change(screen.getByLabelText('Total approved budget (USD)'), {
      target: { value: '1000000' },
    });
    fireEvent.change(screen.getByLabelText('Start date'), {
      target: { value: '2026-06-01' },
    });
    fireEvent.change(screen.getByLabelText('Expected end date'), {
      target: { value: '2026-05-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));

    expect(
      await screen.findByText('Expected end date must be on or after the start date.'),
    ).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();

    // Fix date and submit
    fireEvent.change(screen.getByLabelText('Expected end date'), {
      target: { value: '2026-12-31' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'East Ring Road Upgrade',
          region_district: 'Pune District',
          total_budget: '1000000.00',
          start_date: '2026-06-01',
          expected_end_date: '2026-12-31',
        }),
      );
    });

    expect(
      await screen.findByText(/Project activation prerequisites \(Draft → Active\)/i),
    ).toBeInTheDocument();
  });

  it('allocates budget to activate a Draft project and loads the Audit Trail tab', async () => {
    const draftWithOfficer = makeProject({
      status: 'Draft',
      allocated_budget: '0.00',
      approved_released_amount: '0.00',
      financial_utilization_pct: 0,
      physical_progress_pct: 0,
    });
    const activeAfterBudget = makeProject({
      status: 'Active',
      allocated_budget: '1000000.00',
      latest_tx_hash: '0x' + 'cd'.repeat(32),
    });

    vi.spyOn(projectService, 'get').mockResolvedValue(draftWithOfficer);
    const allocSpy = vi
      .spyOn(projectService, 'allocateBudget')
      .mockResolvedValue(activeAfterBudget);
    const auditSpy = vi.spyOn(auditTrailService, 'getProjectAuditTrail').mockResolvedValue({
      project_id: draftWithOfficer.id,
      project_on_chain_id: 7,
      project_name: draftWithOfficer.name,
      total: 1,
      page: 1,
      page_size: 50,
      items: [
        {
          id: 'evt-1',
          event_type: 'ProjectCreated',
          project_id: draftWithOfficer.id,
          entity_id: draftWithOfficer.id,
          tx_hash: '0x' + 'ef'.repeat(32),
          block_number: 12,
          block_timestamp: '2026-12-25T10:05:00Z',
          log_index: 0,
          event_data: { projectId: 7, totalBudget: 100000000 },
          indexed_at: '2026-12-25T10:05:02Z',
        },
      ],
    });

    renderRoutes(`/projects/${draftWithOfficer.id}/manage`, 'GOVERNMENT_ADMIN');

    expect(await screen.findByText('East Ring Road Upgrade')).toBeInTheDocument();
    expect(screen.getByText(/Project activation prerequisites/i)).toBeInTheDocument();

    // Open Allocate budget dialog and submit
    fireEvent.click(screen.getByRole('button', { name: 'Allocate budget' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm allocation' }));

    await waitFor(() => {
      expect(allocSpy).toHaveBeenCalledWith(draftWithOfficer.id, { amount: '1000000.00' });
    });

    expect(
      await screen.findByText(/Allocated \$1,000,000 on-chain\. Project is now Active\./i),
    ).toBeInTheDocument();

    // Switch to Audit trail tab and verify timeline loads
    const auditTab = screen.getByRole('tab', { name: 'Audit trail' });
    fireEvent.mouseDown(auditTab, { button: 0, ctrlKey: false });
    fireEvent.click(auditTab);

    await waitFor(() => {
      expect(auditSpy).toHaveBeenCalledWith(draftWithOfficer.id, {
        page: 1,
        page_size: 50,
        order: 'desc',
      });
    });

    expect(await screen.findByText('Project created')).toBeInTheDocument();
  });
});
