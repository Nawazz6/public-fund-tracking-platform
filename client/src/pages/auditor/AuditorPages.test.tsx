import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { AI_DISCLAIMER_TEXT } from '@/components/shared/AIDisclaimer';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import type { Role } from '@/lib/roles';
import { aiRiskService } from '@/services/aiRiskService';
import { documentService } from '@/services/documentService';
import { investigationService } from '@/services/investigationService';
import { milestoneService } from '@/services/milestoneService';
import { notificationService } from '@/services/notificationService';
import { projectService } from '@/services/projectService';
import type { AIFlagDetail, AIFlagSummary } from '@/types/aiRisk';
import type { DocumentRecord } from '@/types/document';
import type { EscalationDetail, EscalationSummary, FindingDetail } from '@/types/investigation';
import type { Project } from '@/types/project';
import { WalletContext, type WalletContextValue } from '@/wallet/wallet-context';

const AUDITOR_WALLET = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const TX = `0x${'cd'.repeat(32)}`;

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
  escalations: [],
  finding: null,
};

const underReview: AIFlagDetail = { ...flag, status: 'Under Review' };

const escalator = { id: 'gov-1', full_name: 'Meera Patel', email: 'gov@publicfunds.local' };

const escalation: EscalationDetail = {
  id: 'esc-1',
  reason: 'Payments look ahead of the work.',
  status: 'Open',
  created_at: '2026-12-28T10:00:00Z',
  escalator,
  project: flag.project,
  flag: null,
  finding_id: null,
  finding: null,
};

const report: DocumentRecord = {
  id: 'doc-1',
  project_id: 'proj-1',
  entity_type: 'AUDIT_REPORT',
  entity_id: 'proj-1',
  file_name: 'audit.pdf',
  file_size_bytes: 100,
  mime_type: 'application/pdf',
  ipfs_cid: 'bafyreport',
  storage_mode: 'local',
  gateway_url: '',
  fallback_gateway_url: '',
  privacy_notice: 'Public',
  uploaded_by: 'user-1',
  uploader: null,
  created_at: '2026-12-28T10:00:00Z',
};

const finding: FindingDetail = {
  id: 'finding-1',
  on_chain_id: 3,
  outcome: 'Escalated to External Authorities',
  auditor: { id: 'user-1', full_name: 'Kiran Rao', email: 'user@publicfunds.local' },
  auditor_wallet: AUDITOR_WALLET,
  report_ipfs_cid: 'bafyreport',
  tx_hash: TX,
  created_at: '2026-12-28T11:00:00Z',
  report_narrative: 'Payment was made before the work.',
  is_published: false,
  public_summary: null,
  published_at: null,
  publisher: null,
  report_document: report,
  project: flag.project,
  flag: { id: 'flag-1', on_chain_id: 7, risk_score: 82, status: 'Escalated Externally' },
  escalation_reasons: [],
};

function makeWallet(overrides: Partial<WalletContextValue> = {}): WalletContextValue {
  return {
    hasProvider: true,
    address: AUDITOR_WALLET,
    chainId: 31337,
    isConnected: true,
    isConnecting: false,
    isCorrectNetwork: true,
    signingState: 'idle',
    signingActionLabel: null,
    error: null,
    clearError: vi.fn(),
    connect: vi.fn().mockResolvedValue(AUDITOR_WALLET),
    disconnect: vi.fn(),
    switchToHardhatNetwork: vi.fn(),
    requestFundRelease: vi.fn(),
    recordAuditFinding: vi.fn().mockResolvedValue({ txHash: TX, blockNumber: 9 }),
    ...overrides,
  };
}

function mockEscalations(items: EscalationSummary[]) {
  return vi
    .spyOn(investigationService, 'listEscalations')
    .mockResolvedValue({ items, total: items.length, page: 1, limit: 20 });
}

async function choose(label: string, option: RegExp | string) {
  const trigger = screen.getByLabelText(label);
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

async function fillFinding() {
  await screen.findByText('Record your finding');
  await choose('Outcome', 'Escalated to External Authorities');
  fireEvent.change(screen.getByLabelText('Conclusion'), {
    target: { value: '  Payment was made before the work.  ' },
  });
  fireEvent.change(screen.getByLabelText('Upload audit report'), {
    target: { files: [new File(['%PDF-1.4'], 'audit.pdf', { type: 'application/pdf' })] },
  });
  await screen.findByText('audit.pdf');
}

function sign() {
  fireEvent.click(screen.getByRole('button', { name: 'Review and sign' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sign with MetaMask' }));
}

function mockList(items: AIFlagSummary[]) {
  return vi.spyOn(aiRiskService, 'listFlags').mockResolvedValue({
    items,
    total: items.length,
    page: 1,
    limit: 20,
    disclaimer: AI_DISCLAIMER_TEXT,
  });
}

function renderAt(path: string, role: Role = 'AUDITOR', wallet = makeWallet()) {
  return render(
    <ThemeProvider>
      <AuthProvider
        initialUser={{
          id: 'user-1',
          email: 'user@publicfunds.local',
          full_name: 'Kiran Rao',
          role,
          wallet_address: role === 'AUDITOR' ? AUDITOR_WALLET : null,
          is_active: true,
          created_at: '2026-12-25T10:00:00Z',
          updated_at: '2026-12-25T10:00:00Z',
        }}
      >
        <WalletContext.Provider value={wallet}>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </WalletContext.Provider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('Auditor AI risk pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(notificationService, 'unreadCount').mockResolvedValue(0);
    vi.spyOn(projectService, 'get').mockResolvedValue({
      ...flag.project,
      approved_released_amount: '800000.00',
      financial_utilization_pct: 80,
      physical_progress_pct: 25,
      milestone_count: 4,
      completed_milestone_count: 1,
      overdue_milestone_count: 1,
      allocated_budget: '1000000.00',
      disbursed_amount: '800000.00',
      assigned_officer: null,
    } as Project);
    vi.spyOn(milestoneService, 'listByProject').mockRejectedValue(new Error('not needed'));
    vi.spyOn(documentService, 'upload').mockResolvedValue(report);
  });

  it('lists flags with the disclaimer and opens the explanation', async () => {
    mockList([flag]);
    vi.spyOn(aiRiskService, 'getFlag').mockResolvedValue(flag);
    const start = vi.spyOn(aiRiskService, 'startReview').mockResolvedValue(underReview);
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
    expect(start).toHaveBeenCalledWith('flag-1');
    expect(screen.getByText('Under Review')).toBeInTheDocument();
    expect(await screen.findByText('1 of 4 completed, 1 overdue')).toBeInTheDocument();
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

  it('checks the finding, signs it once with the reserved values and opens the result', async () => {
    vi.spyOn(aiRiskService, 'getFlag').mockResolvedValue(underReview);
    vi.spyOn(aiRiskService, 'startReview').mockResolvedValue(underReview);
    const prepare = vi.spyOn(investigationService, 'prepareFinding').mockResolvedValue({
      project_id: 2,
      finding_id: 3,
      flag_id: 7,
      finding_outcome: 1,
      report_cid: 'bafyreport',
    });
    const record = vi.spyOn(investigationService, 'recordFinding').mockResolvedValue(finding);
    vi.spyOn(investigationService, 'getFinding').mockResolvedValue(finding);
    const wallet = makeWallet();
    renderAt('/auditor/investigate/flag-1', 'AUDITOR', wallet);

    await screen.findByText('Record your finding');
    fireEvent.click(screen.getByRole('button', { name: 'Review and sign' }));
    for (const message of [
      'Choose an outcome.',
      'Write your conclusion.',
      'Upload your audit report.',
    ]) {
      expect(screen.getByText(message)).toBeInTheDocument();
    }

    await fillFinding();
    sign();

    expect(await screen.findByText(/the case is closed/)).toBeInTheDocument();
    const payload = {
      flag_id: 'flag-1',
      outcome: 'Escalated to External Authorities',
      report_narrative: 'Payment was made before the work.',
      report_document_id: 'doc-1',
    };
    expect(prepare).toHaveBeenCalledWith(payload);
    expect(wallet.recordAuditFinding).toHaveBeenCalledTimes(1);
    expect(wallet.recordAuditFinding).toHaveBeenCalledWith({
      projectId: 2,
      findingId: 3,
      flagId: 7,
      findingOutcome: 1,
      reportCid: 'bafyreport',
    });
    expect(record).toHaveBeenCalledWith({ ...payload, finding_id: 3, tx_hash: TX });
  });

  it('keeps a signed finding across a refresh and saves it without signing again', async () => {
    vi.spyOn(aiRiskService, 'getFlag').mockResolvedValue(underReview);
    vi.spyOn(aiRiskService, 'startReview').mockResolvedValue(underReview);
    vi.spyOn(investigationService, 'prepareFinding').mockResolvedValue({
      project_id: 2,
      finding_id: 3,
      flag_id: 7,
      finding_outcome: 1,
      report_cid: 'bafyreport',
    });
    const record = vi
      .spyOn(investigationService, 'recordFinding')
      .mockRejectedValueOnce(new Error('Server stopped'))
      .mockResolvedValue(finding);
    vi.spyOn(investigationService, 'getFinding').mockResolvedValue(finding);
    const wallet = makeWallet();
    const first = renderAt('/auditor/investigate/flag-1', 'AUDITOR', wallet);
    await fillFinding();
    sign();
    expect(await screen.findByText('Finish saving your finding')).toBeInTheDocument();
    expect(await screen.findByText('Server stopped')).toBeInTheDocument();
    first.unmount();

    renderAt('/auditor/investigate/flag-1', 'AUDITOR', wallet);
    fireEvent.click(await screen.findByRole('button', { name: 'Save signed finding' }));
    expect(await screen.findByText(/the case is closed/)).toBeInTheDocument();
    expect(wallet.recordAuditFinding).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[1]).toEqual(record.mock.calls[0]);
    expect(sessionStorage.length).toBe(0);
  });

  it('refuses to sign with a different MetaMask account', async () => {
    vi.spyOn(aiRiskService, 'getFlag').mockResolvedValue(underReview);
    vi.spyOn(aiRiskService, 'startReview').mockResolvedValue(underReview);
    const prepare = vi.spyOn(investigationService, 'prepareFinding');
    const wallet = makeWallet({ address: `0x${'1'.repeat(40)}` });
    renderAt('/auditor/investigate/flag-1', 'AUDITOR', wallet);
    await fillFinding();
    expect(screen.getByText('Switch account in MetaMask')).toBeInTheDocument();
    sign();
    expect(await screen.findByText(/not your registered wallet/)).toBeInTheDocument();
    expect(prepare).not.toHaveBeenCalled();
    expect(wallet.recordAuditFinding).not.toHaveBeenCalled();
  });

  it('shows a closed flag with its finding instead of the form', async () => {
    vi.spyOn(aiRiskService, 'getFlag').mockResolvedValue({
      ...flag,
      status: 'Escalated Externally',
      finding,
    });
    const start = vi.spyOn(aiRiskService, 'startReview');
    renderAt('/auditor/investigate/flag-1');
    expect(await screen.findByRole('link', { name: 'View finding' })).toHaveAttribute(
      'href',
      '/findings/finding-1',
    );
    expect(screen.queryByText('Record your finding')).not.toBeInTheDocument();
    expect(start).not.toHaveBeenCalled();
  });

  it('opens an escalation from its tab and starts the review', async () => {
    mockList([]);
    mockEscalations([escalation]);
    vi.spyOn(investigationService, 'getEscalation').mockResolvedValue(escalation);
    const start = vi
      .spyOn(investigationService, 'startEscalationReview')
      .mockResolvedValue({ ...escalation, status: 'Under Review' });
    renderAt('/auditor/queue?tab=escalations');
    fireEvent.click(await screen.findByRole('link', { name: 'Investigate for Harbour Bridge' }));
    expect(await screen.findByText('Escalated by the Government Admin')).toBeInTheDocument();
    expect(screen.getByText('Under Review')).toBeInTheDocument();
    expect(start).toHaveBeenCalledWith('esc-1');
    expect(await screen.findByText('Record your finding')).toBeInTheDocument();
  });
});

describe('Government Admin escalations', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(notificationService, 'unreadCount').mockResolvedValue(0);
    vi.spyOn(projectService, 'listOfficers').mockResolvedValue([]);
  });

  it('sends a reason and an optional AI flag from an Active project', async () => {
    vi.spyOn(projectService, 'get').mockResolvedValue({
      ...flag.project,
      allocated_budget: '1000000.00',
      disbursed_amount: '0.00',
      assigned_officer: null,
      milestone_count: 0,
      completed_milestone_count: 0,
      overdue_milestone_count: 0,
      description: 'Bridge',
      financial_utilization_pct: 0,
      physical_progress_pct: 0,
      creator: null,
    } as unknown as Project);
    const list = mockList([flag, { ...flag, id: 'closed', status: 'Reviewed — No Action' }]);
    const create = vi.spyOn(investigationService, 'createEscalation').mockResolvedValue(escalation);
    renderAt('/projects/proj-1/manage', 'GOVERNMENT_ADMIN');

    fireEvent.click(await screen.findByRole('button', { name: 'Escalate to Auditor' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send to Auditor' }));
    expect(screen.getByText('Enter the reason for this escalation.')).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith({ page: 1, project_id: 'proj-1' });

    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Check payments.' } });
    await screen.findByLabelText('Related AI flag');
    await choose('Related AI flag', /Risk score 82/);
    fireEvent.click(screen.getByRole('button', { name: 'Send to Auditor' }));
    expect(await screen.findByText(/Concern sent to the Auditor/)).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith({
      project_id: 'proj-1',
      reason: 'Check payments.',
      flag_id: 'flag-1',
    });
  });

  it('follows escalations and opens the finished finding', async () => {
    mockEscalations([
      escalation,
      { ...escalation, id: 'esc-2', status: 'Escalated Externally', finding_id: 'finding-1' },
    ]);
    vi.spyOn(investigationService, 'getFinding').mockResolvedValue(finding);
    renderAt('/escalations', 'GOVERNMENT_ADMIN');
    expect(await screen.findByText('Awaiting Auditor')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'View finding for Harbour Bridge' }));
    expect(await screen.findByText('Payment was made before the work.')).toBeInTheDocument();
    // The case page is for Auditors only
    expect(screen.queryByRole('link', { name: 'Risk score 82' })).not.toBeInTheDocument();
  });

  it('publishes, edits and withdraws the public summary of a finding', async () => {
    vi.spyOn(investigationService, 'listFindings').mockResolvedValue({
      items: [
        {
          id: 'finding-1',
          outcome: finding.outcome,
          created_at: finding.created_at,
          report_ipfs_cid: finding.report_ipfs_cid,
          auditor: finding.auditor,
          project: flag.project,
          is_published: false,
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    });
    vi.spyOn(investigationService, 'getFinding').mockResolvedValue(finding);
    const live: FindingDetail = {
      ...finding,
      is_published: true,
      public_summary: 'Paid too early.',
      published_at: '2026-12-28T12:00:00Z',
      publisher: escalator,
    };
    const publish = vi
      .spyOn(investigationService, 'publishSummary')
      .mockRejectedValueOnce(new Error('Server busy.'))
      .mockResolvedValue(live);
    const withdraw = vi
      .spyOn(investigationService, 'withdrawSummary')
      .mockResolvedValue({ ...live, is_published: false });
    renderAt('/escalations?tab=findings', 'GOVERNMENT_ADMIN');
    fireEvent.click(await screen.findByRole('link', { name: 'View finding for Harbour Bridge' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    expect(screen.getByText('Write a public summary first.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Summary for citizens'), {
      target: { value: '  Paid too early. ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(publish).not.toHaveBeenCalled();

    // A failed save keeps the dialog and the text, so it can be tried again
    fireEvent.click(screen.getByRole('button', { name: 'Publish summary' }));
    expect(await screen.findByText('Server busy.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish summary' }));
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(publish).toHaveBeenLastCalledWith('finding-1', 'Paid too early.');
    expect(screen.getByText(/by Meera Patel/)).toBeInTheDocument();
    const publicLink = screen.getByRole('link', { name: 'View public page' });
    expect(publicLink).toHaveAttribute('href', '/projects/proj-1');
    expect(publicLink).toHaveAttribute('target', '_blank');
    expect(publicLink).toHaveAttribute('rel', 'noopener noreferrer');

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw summary' }));
    expect(await screen.findByLabelText('Summary for citizens')).toHaveValue('Paid too early.');
    expect(withdraw).toHaveBeenCalledWith('finding-1');
  });

  it('lets the Auditor see the publishing status but not change it', async () => {
    vi.spyOn(investigationService, 'getFinding').mockResolvedValue(finding);
    renderAt('/findings/finding-1', 'AUDITOR');
    expect(await screen.findByText('Not published')).toBeInTheDocument();
    expect(screen.queryByText('Public summary')).not.toBeInTheDocument();
  });
});
