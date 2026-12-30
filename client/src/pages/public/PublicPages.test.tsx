import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import { publicService } from '@/services/publicService';
import type { PublicProject, PublicProjectDetail } from '@/types/public';
import { WalletProvider } from '@/wallet/WalletContext';

const road: PublicProject = {
  id: 'proj-1',
  project_code: 'PRJ-2026-0002',
  name: 'Road fix',
  category: 'Roads',
  state: 'Maharashtra',
  city: 'Panvel',
  region_district: 'Raigad',
  status: 'Active',
  currency: 'INR',
  total_budget: '1000000.00',
  released_amount: '49000.00',
  financial_utilization_pct: 4.9,
  physical_progress_pct: 30,
  overdue_milestone_count: 0,
};

const detail: PublicProjectDetail = {
  ...road,
  description: 'Fix road issues',
  site_address: 'Khanda colony main street',
  allocated_budget: '200000.00',
  milestones: [
    { name: 'Fix half', due_date: '2026-12-28', status: 'Missed/Overdue' },
    { name: 'Fix the rest', due_date: '2027-02-01', status: 'Active' },
  ],
};

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <AuthProvider initialUser={null}>
        <WalletProvider>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </WalletProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

function mockList(items: PublicProject[], total = items.length) {
  return vi
    .spyOn(publicService, 'listProjects')
    .mockResolvedValue({ items, total, page: 1, limit: 12 });
}

describe('Public website', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(publicService, 'overview').mockResolvedValue({
      project_count: 3,
      completed_count: 1,
      overdue_project_count: 1,
      totals: [
        { currency: 'INR', total_budget: '1500000.00', released_amount: '49000.00' },
        { currency: 'USD', total_budget: '900.00', released_amount: '0.00' },
      ],
      cities: ['Panvel'],
      regions: ['Kerala', 'Raigad'],
      categories: ['Roads'],
    });
    vi.spyOn(publicService, 'getProject').mockResolvedValue(detail);
    vi.spyOn(publicService, 'timeline').mockResolvedValue({
      currency: 'INR',
      items: [
        {
          event_type: 'AuditFindingRecorded',
          occurred_at: '2026-12-28T10:00:00Z',
          block_number: 15,
          amount: null,
          milestone_name: null,
          outcome: 'Escalated to External Authorities',
        },
        {
          event_type: 'FundReleaseApproved',
          occurred_at: '2026-12-27T10:00:00Z',
          block_number: 7,
          amount: '25000',
          milestone_name: 'Fix half',
          outcome: null,
        },
      ],
      total: 2,
      page: 1,
      limit: 20,
    });
    vi.spyOn(publicService, 'auditSummaries').mockResolvedValue([
      {
        outcome: 'Escalated to External Authorities',
        summary: 'Money was released ahead of the work.',
        audited_at: '2026-12-28T10:00:00Z',
      },
    ]);
  });

  it('shows totals per currency and a card for each project', async () => {
    mockList([road]);
    renderAt('/');
    const totals = await screen.findByLabelText('All public projects');
    expect(within(totals).getByText('₹15,00,000')).toBeInTheDocument();
    expect(within(totals).getByText('$900')).toBeInTheDocument();
    expect(within(totals).getByText('2 active • 1 completed')).toBeInTheDocument();

    const link = await screen.findByRole('link', { name: 'Road fix' });
    expect(link).toHaveAttribute('href', '/projects/proj-1');
    expect(screen.getByText('Panvel, Raigad, Maharashtra')).toBeInTheDocument();
    expect(screen.getByText('PRJ-2026-0002')).toBeInTheDocument();
    expect(screen.getByText('(4.9%)')).toBeInTheDocument();
    expect(screen.getByText('1 project')).toBeInTheDocument();
  });

  it('says what stands out about each project', async () => {
    mockList([
      { ...road, id: 'a', name: 'Late road', overdue_milestone_count: 2 },
      { ...road, id: 'b', name: 'Unpaid road', released_amount: '0.00' },
      { ...road, id: 'c', name: 'Done road', status: 'Completed', overdue_milestone_count: 1 },
    ]);
    renderAt('/');
    const card = async (name: string) =>
      within((await screen.findByRole('link', { name })).closest('li')!);
    expect((await card('Late road')).getByText('2 milestones are overdue')).toBeInTheDocument();
    expect((await card('Unpaid road')).getByText('No money released yet')).toBeInTheDocument();
    expect((await card('Done road')).getByText('Project completed')).toBeInTheDocument();
    expect((await card('Done road')).queryByText(/overdue/)).not.toBeInTheDocument();
  });

  it('switches quick filters on and off', async () => {
    const list = mockList([road]);
    renderAt('/');
    const overdue = await screen.findByRole('button', { name: 'Overdue milestones' });
    fireEvent.click(overdue);
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 1, overdue: true }));
    expect(overdue).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Panvel' }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({ page: 1, overdue: true, search: 'Panvel' }),
    );
    expect(screen.getByRole('searchbox', { name: 'Search projects' })).toHaveValue('Panvel');

    fireEvent.click(overdue);
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 1, search: 'Panvel' }));
  });

  it('searches at once with the Search button', async () => {
    const list = mockList([road]);
    renderAt('/');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: ' neon ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 1, search: 'neon' }));
  });

  it('filters by region and search, starting from page one, then clears', async () => {
    const list = mockList([road]);
    renderAt('/?page=2');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 2 }));

    await screen.findByRole('link', { name: 'Road fix' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Region' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Raigad' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 1, region: 'Raigad' }));

    const box = screen.getByRole('searchbox', { name: 'Search projects' });
    fireEvent.change(box, { target: { value: 'road ' } });
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({ page: 1, region: 'Raigad', search: 'road' }),
    );
    expect(box).toHaveValue('road ');

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ page: 1 }));
    expect(box).toHaveValue('');
  });

  it('explains an empty search and recovers from a failed load', async () => {
    const list = mockList([]).mockRejectedValueOnce(new Error('offline'));
    renderAt('/?search=zzz');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No matching projects')).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith({ page: 1, search: 'zzz' });
  });

  it('shows money, milestones, payments and audit results of a project', async () => {
    renderAt('/projects/proj-1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Road fix' })).toBeInTheDocument();
    expect(screen.getAllByText('₹49,000')).toHaveLength(2);
    const details = within(screen.getByRole('region', { name: 'Project details' }));
    expect(details.getByText('Khanda colony main street')).toBeInTheDocument();
    expect(details.getByText('₹2,00,000')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(await screen.findByText('₹25,000 released for Fix half.')).toBeInTheDocument();
    expect(screen.getByText('Recorded on the blockchain, block 7')).toBeInTheDocument();
    expect(await screen.findByText('Money was released ahead of the work.')).toBeInTheDocument();
  });

  it('leaves out a missing address and says when nothing is published', async () => {
    vi.spyOn(publicService, 'getProject').mockResolvedValue({
      ...detail,
      site_address: '',
      milestones: [],
    });
    vi.spyOn(publicService, 'auditSummaries').mockResolvedValue([]);
    renderAt('/projects/proj-1');
    expect(await screen.findByText('No milestones have been set yet.')).toBeInTheDocument();
    expect(await screen.findByText('No audit results have been published.')).toBeInTheDocument();
    expect(screen.queryByText('Site address')).not.toBeInTheDocument();
  });

  it('shows a clear message for a project that is not public', async () => {
    vi.spyOn(publicService, 'getProject').mockRejectedValue(new Error('Project not found.'));
    renderAt('/projects/missing');
    expect(await screen.findByText('Project not found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All projects' })).toHaveAttribute(
      'href',
      '/#projects',
    );
    expect(publicService.timeline).not.toHaveBeenCalled();
  });
});
