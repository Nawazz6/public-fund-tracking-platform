import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import type { Role } from '@/lib/roles';
import { ProjectMilestonesPanel } from '@/pages/projects/ProjectMilestonesPanel';
import { milestoneService } from '@/services/milestoneService';
import type { AuthUser } from '@/types/auth';
import type { Milestone } from '@/types/milestone';
import type { Project } from '@/types/project';

const OFFICER_ID = '22222222-2222-2222-2222-222222222222';
const GOV_ID = '00000000-0000-0000-0000-000000000010';

function makeUser(role: Role, id: string): AuthUser {
  return {
    id,
    email: `${role.toLowerCase()}@publicfunds.gov`,
    full_name: role === 'DEPARTMENT_OFFICER' ? 'Eren Yeager' : 'Reiss',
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
    on_chain_id: 1,
    project_code: 'PRJ-2026-0001',
    name: 'Neon Road',
    description: 'Four-lane urban corridor resurfacing and stormwater drainage.',
    category: 'Roads',
    state: 'Maharashtra',
    city: 'Pune',
    region_district: 'Pune',
    site_address: 'Baner Road Junction, Pune 411045',
    currency: 'INR',
    total_budget: '1000000.00',
    allocated_budget: '600000.00',
    disbursed_amount: '0.00',
    approved_released_amount: '0.00',
    financial_utilization_pct: 0,
    physical_progress_pct: 40,
    start_date: '2026-01-15',
    expected_end_date: '2026-12-31',
    status: 'Active',
    assigned_officer_id: OFFICER_ID,
    assigned_officer: {
      id: OFFICER_ID,
      full_name: 'Eren Yeager',
      email: 'officer@publicfunds.gov',
    },
    created_by: GOV_ID,
    creator: {
      id: GOV_ID,
      full_name: 'Reiss',
      email: 'govadmin@publicfunds.gov',
    },
    milestone_count: 1,
    completed_milestone_count: 0,
    overdue_milestone_count: 0,
    pending_release_count: 0,
    latest_tx_hash: null,
    created_at: '2026-12-25T10:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
    ...overrides,
  };
}

function makeMilestone(overrides: Partial<Milestone> = {}): Milestone {
  return {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    on_chain_id: 1,
    project_id: '11111111-1111-1111-1111-111111111111',
    name: 'Foundation & Piling',
    deliverable_description: 'Complete 24 reinforced concrete foundation piles.',
    budget_portion: '200000.00',
    disbursed_amount: '0.00',
    due_date: '2026-06-01',
    status: 'Active',
    physical_progress_pct: 40,
    progress_entry_count: 1,
    latest_progress_note: 'Completed 10 piles on east span.',
    latest_progress_at: '2026-12-26T10:00:00Z',
    latest_tx_hash: null,
    created_at: '2026-12-25T10:00:00Z',
    completed_at: null,
    missed_at: null,
    ...overrides,
  };
}

describe('Phase 9 ProjectMilestonesPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('allows the assigned Department Officer to define milestones, log progress, view history, and complete milestones', async () => {
    const project = makeProject();
    const initialMilestone = makeMilestone();
    const createdMilestone = makeMilestone({
      id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      on_chain_id: 2,
      name: 'Stormwater Culverts',
      budget_portion: '150000.00',
      physical_progress_pct: 0,
      progress_entry_count: 0,
      latest_tx_hash: '0x' + 'aa'.repeat(32),
    });

    vi.spyOn(milestoneService, 'listByProject').mockResolvedValue({
      project_id: project.id,
      allocated_budget: '600000.00',
      total_milestone_budget: '200000.00',
      remaining_milestone_budget: '400000.00',
      project_physical_progress_pct: 40,
      items: [initialMilestone],
      total: 1,
    });
    const createSpy = vi.spyOn(milestoneService, 'create').mockResolvedValue(createdMilestone);
    const progressSpy = vi.spyOn(milestoneService, 'recordProgress').mockResolvedValue({
      id: 'prog-2',
      project_id: project.id,
      milestone_id: initialMilestone.id,
      progress_percentage: 75,
      description: '18 of 24 piles poured and verified.',
      recorded_by: OFFICER_ID,
      recorder: { id: OFFICER_ID, full_name: 'Eren Yeager', email: 'officer@publicfunds.gov' },
      created_at: '2026-12-27T09:00:00Z',
    });
    const historySpy = vi.spyOn(milestoneService, 'listProgress').mockResolvedValue([
      {
        id: 'prog-1',
        project_id: project.id,
        milestone_id: initialMilestone.id,
        progress_percentage: 40,
        description: 'Completed 10 piles on east span.',
        recorded_by: OFFICER_ID,
        recorder: { id: OFFICER_ID, full_name: 'Eren Yeager', email: 'officer@publicfunds.gov' },
        created_at: '2026-12-26T10:00:00Z',
      },
    ]);
    const completeSpy = vi
      .spyOn(milestoneService, 'complete')
      .mockResolvedValue(makeMilestone({ status: 'Completed', completed_at: '2026-12-27T11:00:00Z' }));

    const onProjectChanged = vi.fn();
    const onFeedback = vi.fn();

    render(
      <ThemeProvider>
        <AuthProvider initialUser={makeUser('DEPARTMENT_OFFICER', OFFICER_ID)}>
          <ProjectMilestonesPanel
            project={project}
            onProjectChanged={onProjectChanged}
            onFeedback={onFeedback}
          />
        </AuthProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('Foundation & Piling')).toBeInTheDocument();
    expect(screen.getAllByText('40%').length).toBeGreaterThan(0);

    // 1. Define a new milestone via modal
    fireEvent.click(screen.getByRole('button', { name: 'Define milestone' }));
    const defineDialog = await screen.findByRole('dialog');
    fireEvent.change(within(defineDialog).getByLabelText('Milestone name'), {
      target: { value: 'Stormwater Culverts' },
    });
    fireEvent.change(within(defineDialog).getByLabelText('Budget portion (INR)'), {
      target: { value: '150000' },
    });
    fireEvent.click(within(defineDialog).getByLabelText('Target due date'));
    const picker = await screen.findByRole('dialog', { name: 'Choose date' });
    fireEvent.change(within(picker).getByLabelText('Select year'), { target: { value: '2026' } });
    fireEvent.change(within(picker).getByLabelText('Select month'), { target: { value: '7' } });
    fireEvent.click(within(picker).getByRole('button', { name: '15 Aug 2026' }));
    fireEvent.change(within(defineDialog).getByLabelText('Deliverable description'), {
      target: { value: 'Install reinforced concrete stormwater culverts across 4km.' },
    });
    fireEvent.click(within(defineDialog).getByRole('button', { name: 'Define milestone' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(project.id, {
        name: 'Stormwater Culverts',
        deliverable_description: 'Install reinforced concrete stormwater culverts across 4km.',
        budget_portion: '150000.00',
        due_date: '2026-08-15',
      });
    });
    expect(onProjectChanged).toHaveBeenCalled();

    // 2. Log monotonic physical progress (75%)
    fireEvent.click(screen.getByRole('button', { name: 'Log progress' }));
    const progressDialog = await screen.findByRole('dialog');
    fireEvent.click(within(progressDialog).getByRole('button', { name: '75%' }));
    fireEvent.change(within(progressDialog).getByLabelText('Site inspection notes'), {
      target: { value: '18 of 24 piles poured and verified.' },
    });
    fireEvent.click(within(progressDialog).getByRole('button', { name: 'Save progress update' }));

    await waitFor(() => {
      expect(progressSpy).toHaveBeenCalledWith(initialMilestone.id, {
        progress_percentage: 75,
        description: '18 of 24 piles poured and verified.',
      });
    });

    // 3. Expand physical progress history
    fireEvent.click(screen.getByRole('button', { name: /Physical progress log/i }));
    await waitFor(() => {
      expect(historySpy).toHaveBeenCalledWith(initialMilestone.id);
    });
    expect(await screen.findByText('Eren Yeager')).toBeInTheDocument();

    // 4. Complete milestone explicitly
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    const completeDialog = await screen.findByRole('dialog');
    fireEvent.click(within(completeDialog).getByRole('button', { name: 'Confirm completion' }));

    await waitFor(() => {
      expect(completeSpy).toHaveBeenCalledWith(initialMilestone.id);
    });
  });

  it('hides Officer mutation controls for Government Admin (read-only milestone view)', async () => {
    const project = makeProject();
    vi.spyOn(milestoneService, 'listByProject').mockResolvedValue({
      project_id: project.id,
      allocated_budget: '600000.00',
      total_milestone_budget: '200000.00',
      remaining_milestone_budget: '400000.00',
      project_physical_progress_pct: 40,
      items: [makeMilestone()],
      total: 1,
    });

    render(
      <ThemeProvider>
        <AuthProvider initialUser={makeUser('GOVERNMENT_ADMIN', GOV_ID)}>
          <ProjectMilestonesPanel
            project={project}
            onProjectChanged={vi.fn()}
            onFeedback={vi.fn()}
          />
        </AuthProvider>
      </ThemeProvider>,
    );

    expect(await screen.findByText('Foundation & Piling')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Define milestone' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Log progress' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
  });
});
