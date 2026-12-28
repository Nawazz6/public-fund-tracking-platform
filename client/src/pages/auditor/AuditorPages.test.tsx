import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { AI_DISCLAIMER_TEXT } from '@/components/shared/AIDisclaimer';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import type { Role } from '@/lib/roles';
import { aiRiskService } from '@/services/aiRiskService';
import { notificationService } from '@/services/notificationService';
import type { AIFlagDetail, AIFlagSummary } from '@/types/aiRisk';
import { WalletProvider } from '@/wallet/WalletContext';

const flag: AIFlagDetail = {
  id: 'flag-1',
  on_chain_id: 7,
  risk_score: 82,
  anomaly_types: ['AI-CAP-01'],
  contributing_factors: [
    {
      capability: 'AI-CAP-01',
      name: 'Financial-Physical Mismatch',
      severity: 'HIGH',
      metric_observed: 'Financial: 80%, Physical: 25%',
      narrative: 'Financial utilization is 55 percentage points ahead of physical progress.',
    },
    {
      capability: 'AI-CAP-03',
      name: 'Project Delay Risk',
      severity: 'LOW',
      metric_observed: '1 overdue milestone, up to 2 days late',
      narrative: "Milestone 'Piers' is past its due date.",
    },
  ],
  status: 'Open',
  created_at: '2026-12-28T10:00:00Z',
  trigger_event_type: 'FundReleaseApproved',
  tx_hash: `0x${'ab'.repeat(32)}`,
  disclaimer: AI_DISCLAIMER_TEXT,
  project: {
    id: 'proj-1',
    project_code: 'PRJ-2026-0009',
    name: 'Harbour Bridge',
    status: 'Active',
    category: 'Transport',
    city: 'Pune',
    state: 'Maharashtra',
    currency: 'INR',
    total_budget: '1000000.00',
    start_date: '2026-01-01',
    expected_end_date: '2026-12-31',
  },
};

function mockList(items: AIFlagSummary[]) {
  return vi.spyOn(aiRiskService, 'listFlags').mockResolvedValue({
    items,
    total: items.length,
    page: 1,
    limit: 20,
    disclaimer: AI_DISCLAIMER_TEXT,
  });
}

function renderAt(path: string, role: Role = 'AUDITOR') {
  return render(
    <ThemeProvider>
      <AuthProvider
        initialUser={{
          id: 'user-1',
          email: 'user@publicfunds.local',
          full_name: 'Kiran Rao',
          role,
          wallet_address: null,
          is_active: true,
          created_at: '2026-12-25T10:00:00Z',
          updated_at: '2026-12-25T10:00:00Z',
        }}
      >
        <WalletProvider>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </WalletProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('Auditor AI risk pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(notificationService, 'unreadCount').mockResolvedValue(0);
  });

  it('lists flags with the disclaimer and opens the explanation', async () => {
    mockList([flag]);
    vi.spyOn(aiRiskService, 'getFlag').mockResolvedValue(flag);
    renderAt('/auditor/queue');

    const row = (await screen.findByText('Harbour Bridge')).closest('tr')!;
    expect(within(row).getByText('82')).toBeInTheDocument();
    expect(within(row).getByText('High')).toBeInTheDocument();
    // Only real problem types are listed; minor factors stay on the detail page
    expect(within(row).getByText('Financial-Physical Mismatch')).toBeInTheDocument();
    expect(screen.getByText(AI_DISCLAIMER_TEXT)).toBeInTheDocument();

    fireEvent.click(within(row).getByRole('link', { name: 'View flag for Harbour Bridge' }));

    expect(await screen.findByRole('img', { name: 'Risk score 82 out of 100' })).toBeInTheDocument();
    expect(aiRiskService.getFlag).toHaveBeenCalledWith('flag-1');
    expect(screen.getByText('Financial: 80%, Physical: 25%')).toBeInTheDocument();
    expect(screen.getByText('Project Delay Risk')).toBeInTheDocument();
    expect(screen.getByText('Fund release approved')).toBeInTheDocument();
    expect(screen.getByText(AI_DISCLAIMER_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open project' })).toHaveAttribute(
      'href',
      '/projects/proj-1/manage',
    );
  });

  it('explains an empty queue', async () => {
    mockList([]);
    renderAt('/auditor/queue');
    expect(await screen.findByText('No AI risk flags')).toBeInTheDocument();
  });

  it('recovers from a failed load', async () => {
    const list = mockList([flag]).mockRejectedValueOnce(new Error('offline'));
    renderAt('/auditor/queue');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Harbour Bridge')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('offers a way back when a flag cannot be loaded', async () => {
    vi.spyOn(aiRiskService, 'getFlag').mockRejectedValue(new Error('missing'));
    renderAt('/auditor/investigate/unknown');
    expect(await screen.findByRole('link', { name: 'Back to risk queue' })).toHaveAttribute(
      'href',
      '/auditor/queue',
    );
  });

  it('keeps other roles out', async () => {
    const list = mockList([flag]);
    renderAt('/auditor/queue', 'CONTRACTOR');
    await waitFor(() => expect(screen.queryByText('Harbour Bridge')).not.toBeInTheDocument());
    expect(list).not.toHaveBeenCalled();
  });
});
