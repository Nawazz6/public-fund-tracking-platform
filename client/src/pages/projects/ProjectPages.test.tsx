import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import { INDIA_STATES } from '@/data/indiaLocations';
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
    state: 'Maharashtra',
    city: 'Pune',
    region_district: 'Pune District',
    site_address: 'Survey No. 42, East Ring Road Corridor, Hadapsar, Pune 411028',
    currency: 'INR',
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

  it.each([
    { currency: 'INR' as const, expectedAllocated: '₹6,00,000', expectedTotal: 'of ₹10,00,000' },
    { currency: 'USD' as const, expectedAllocated: '$600,000', expectedTotal: 'of $1,000,000' },
  ])(
    'renders project list metrics in $currency with city/state location and hides New project for Auditors',
    async ({ currency, expectedAllocated, expectedTotal }) => {
      vi.spyOn(projectService, 'list').mockResolvedValue({
        items: [makeProject({ currency })],
        total: 1,
        page: 1,
        page_size: 15,
      });

      renderRoutes('/projects', 'AUDITOR');

      expect(await screen.findByText('East Ring Road Upgrade')).toBeInTheDocument();
      expect(screen.getByText('PRJ-RD-101 · #7')).toBeInTheDocument();
      expect(screen.getByText('Pune, Maharashtra')).toBeInTheDocument();
      expect(screen.getByText(expectedAllocated)).toBeInTheDocument();
      expect(screen.getByText(expectedTotal)).toBeInTheDocument();
      expect(screen.getByText('(25%)')).toBeInTheDocument();
      expect(screen.getByText('40%')).toBeInTheDocument();
      expect(screen.getByText('Rajesh Sharma')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'New project' })).not.toBeInTheDocument();
    },
  );

  it('clears red field warnings on typing, enforces digits-only budget with +/-1000 stepper and INR default', async () => {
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
    vi.spyOn(projectService, 'listOfficers').mockResolvedValue([]);

    renderRoutes('/projects/new', 'GOVERNMENT_ADMIN');

    // Step 1 empty submit shows per-field red warnings; City & District start disabled
    expect(INDIA_STATES).toHaveLength(36);
    expect(screen.getByLabelText('City')).toBeDisabled();
    expect(screen.getByLabelText('District / region')).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Continue to budget' }));
    expect(await screen.findByText('Project name must be at least 3 characters.')).toBeInTheDocument();
    expect(screen.getByText('Select a state or union territory.')).toBeInTheDocument();
    expect(screen.getByText('Select or enter a city.')).toBeInTheDocument();
    expect(screen.getByText('Select or enter a district.')).toBeInTheDocument();
    expect(screen.getByText('Enter the street or site address (at least 5 characters).')).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();

    // Typing into Project name immediately clears its red warning while others remain
    const nameInput = screen.getByLabelText('Project name');
    fireEvent.change(nameInput, { target: { value: 'East Ring Road Upgrade' } });
    expect(screen.queryByText('Project name must be at least 3 characters.')).not.toBeInTheDocument();
    expect(screen.getByText('Select a state or union territory.')).toBeInTheDocument();

    // Select State -> clears State warning & unlocks City + District dropdowns for Maharashtra only
    fireEvent.click(screen.getByLabelText('State / UT'));
    fireEvent.click(await screen.findByRole('option', { name: 'Maharashtra' }));
    expect(screen.queryByText('Select a state or union territory.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('City')).not.toBeDisabled();
    expect(screen.getByLabelText('District / region')).not.toBeDisabled();

    // Select City (Pune) and verify another state's city (Kochi) is NOT listed
    fireEvent.click(screen.getByLabelText('City'));
    expect(screen.queryByRole('option', { name: 'Kochi' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('option', { name: 'Pune' }));

    // Select District (Pune)
    fireEvent.click(screen.getByLabelText('District / region'));
    fireEvent.click(await screen.findByRole('option', { name: 'Pune' }));

    fireEvent.change(screen.getByLabelText('Site / project address'), {
      target: { value: 'Survey No. 42, East Ring Road Corridor, Hadapsar, Pune 411028' },
    });
    fireEvent.change(screen.getByLabelText('Scope description'), {
      target: { value: 'Four-lane resurfacing and stormwater drainage upgrade along East Ring Road.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to budget' }));

    const budgetInput = await screen.findByLabelText('Total approved budget');
    expect(screen.getByLabelText('Budget currency')).toHaveTextContent('INR (₹)');

    // Formatted integral paste converts cleanly (1,000.00 -> 1000) without 100x inflation
    fireEvent.paste(budgetInput, {
      clipboardData: { getData: () => '1,000.00' },
    });
    expect(budgetInput).toHaveValue('1000');

    // Non-integral decimal and invalid character inputs are rejected without changing the value
    fireEvent.paste(budgetInput, {
      clipboardData: { getData: () => '2,500.50' },
    });
    expect(budgetInput).toHaveValue('1000');

    fireEvent.change(budgetInput, { target: { value: '99ab$!@#9000.55e+' } });
    expect(budgetInput).toHaveValue('1000');

    // Step adjuster increases and decreases strictly by 1,000
    fireEvent.change(budgetInput, { target: { value: '1000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Increase amount by 1,000' }));
    expect(budgetInput).toHaveValue('1001000');
    fireEvent.click(screen.getByRole('button', { name: 'Decrease amount by 1,000' }));
    expect(budgetInput).toHaveValue('1000000');

    // Step 2: test DatePicker Month/Year/Day selection + invalid date range validation
    async function pickDate(fieldLabel: string, year: string, monthIndex: string, dayAriaLabel: string) {
      fireEvent.click(screen.getByLabelText(fieldLabel));
      const pickerDialog = await screen.findByRole('dialog', { name: 'Choose date' });
      fireEvent.change(within(pickerDialog).getByLabelText('Select year'), {
        target: { value: year },
      });
      fireEvent.change(within(pickerDialog).getByLabelText('Select month'), {
        target: { value: monthIndex },
      });
      fireEvent.click(within(pickerDialog).getByRole('button', { name: dayAriaLabel }));
    }

    // Pick End date (May 1, 2026) before Start date (June 1, 2026) -> Zod blocks submission
    await pickDate('Expected end date', '2026', '4', '01 May 2026');
    await pickDate('Start date', '2026', '5', '01 Jun 2026');
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));

    expect(
      await screen.findByText('Expected end date must be on or after the start date.'),
    ).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();

    // Update Expected end date via DatePicker to Dec 31, 2026 -> red warning clears immediately
    await pickDate('Expected end date', '2026', '11', '31 Dec 2026');
    expect(
      screen.queryByText('Expected end date must be on or after the start date.'),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'East Ring Road Upgrade',
          state: 'Maharashtra',
          city: 'Pune',
          region_district: 'Pune',
          site_address: 'Survey No. 42, East Ring Road Corridor, Hadapsar, Pune 411028',
          currency: 'INR',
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

  it.each([
    ['?tab=audit-trail', 'Audit trail'],
    ['?tab=unknown', 'Overview'],
    ['', 'Overview'],
  ])('opens the tab named in the URL (%s)', async (query, expectedTab) => {
    vi.spyOn(projectService, 'get').mockResolvedValue(makeProject());
    vi.spyOn(projectService, 'listOfficers').mockResolvedValue([]);
    vi.spyOn(auditTrailService, 'getProjectAuditTrail').mockRejectedValue(new Error('Not needed'));

    renderRoutes(`/projects/${makeProject().id}/manage${query}`, 'DEPARTMENT_OFFICER');

    expect(await screen.findByRole('tab', { name: expectedTab })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('preloads officers for smooth modal, allocates INR budget, and loads the Audit Trail tab', async () => {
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
    const officersSpy = vi.spyOn(projectService, 'listOfficers').mockResolvedValue([
      {
        id: '22222222-2222-2222-2222-222222222222',
        full_name: 'Rajesh Sharma',
        email: 'officer@publicfunds.gov',
      },
    ]);
    const allocSpy = vi
      .spyOn(projectService, 'allocateBudget')
      .mockResolvedValue(activeAfterBudget);
    const auditSpy = vi.spyOn(auditTrailService, 'getProjectAuditTrail').mockResolvedValue({
      project_id: draftWithOfficer.id,
      project_on_chain_id: 7,
      project_name: draftWithOfficer.name,
      project_currency: 'INR',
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

    // Officers are pre-fetched on mount so opening Assign Officer dialog has zero layout jump
    await waitFor(() => {
      expect(officersSpy).toHaveBeenCalledTimes(1);
    });

    // Open Allocate budget dialog and submit
    fireEvent.click(screen.getByRole('button', { name: 'Allocate budget' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm allocation' }));

    await waitFor(() => {
      expect(allocSpy).toHaveBeenCalledWith(draftWithOfficer.id, { amount: '1000000.00' });
    });

    expect(
      await screen.findByText(/Allocated ₹10,00,000 on-chain\. Project is now Active\./i),
    ).toBeInTheDocument();

    // Switch to Audit trail tab and verify timeline renders INR amount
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
    expect(screen.getByText(/anchored with budget ₹10,00,000\./i)).toBeInTheDocument();
  });
});
