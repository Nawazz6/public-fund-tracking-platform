import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/contexts/AuthProvider';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import type { Role } from '@/lib/roles';
import { FundReleaseReviewPage } from '@/pages/releases/FundReleaseReviewPage';
import { FundReleaseSubmitPage } from '@/pages/releases/FundReleaseSubmitPage';
import { documentService } from '@/services/documentService';
import {
  buildCanonicalEvidenceCids,
  decimalStringToMinorUnits,
  fundReleaseService,
} from '@/services/fundReleaseService';
import { milestoneService } from '@/services/milestoneService';
import { projectService } from '@/services/projectService';
import type { AuthUser } from '@/types/auth';
import type { DocumentRecord } from '@/types/document';
import type { FundRelease } from '@/types/fundRelease';
import type { Milestone } from '@/types/milestone';
import type { Project } from '@/types/project';
import type { WalletContextValue } from '@/wallet/wallet-context';
import { WalletContext } from '@/wallet/wallet-context';

const CONTRACTOR_WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const SAMPLE_TX = '0x' + 'ab'.repeat(32);

function makeUser(role: Role, wallet_address: string | null = null): AuthUser {
  return {
    id: `user-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@publicfunds.local`,
    full_name:
      role === 'CONTRACTOR'
        ? 'Apex Infra'
        : role === 'DEPARTMENT_OFFICER'
          ? 'Eren Yeager'
          : 'Meera Patel',
    role,
    wallet_address,
    is_active: true,
    created_at: '2026-12-25T10:00:00Z',
    updated_at: '2026-12-25T10:00:00Z',
  };
}

function makeProject(): Project {
  return {
    id: 'proj-1',
    on_chain_id: 2,
    project_code: 'PRJ-2026-0002',
    name: 'Road fix',
    description: 'Four-lane resurfacing and drainage.',
    category: 'Roads',
    state: 'Maharashtra',
    city: 'Panvel',
    region_district: 'Raigad',
    site_address: 'Old Mumbai-Pune Highway, Panvel',
    currency: 'INR',
    total_budget: '1000000.00',
    allocated_budget: '400000.00',
    disbursed_amount: '0.00',
    approved_released_amount: '0.00',
    financial_utilization_pct: 0,
    physical_progress_pct: 50,
    start_date: '2026-01-15',
    expected_end_date: '2026-12-31',
    status: 'Active',
    assigned_officer_id: 'user-department_officer',
    assigned_officer: {
      id: 'user-department_officer',
      full_name: 'Eren Yeager',
      email: 'officer@publicfunds.local',
    },
    created_at: '2026-01-15T10:00:00Z',
    updated_at: '2026-01-15T10:00:00Z',
    created_by: 'user-government_admin',
    creator: null,
    milestone_count: 1,
    completed_milestone_count: 0,
    overdue_milestone_count: 0,
    pending_release_count: 0,
    latest_tx_hash: SAMPLE_TX,
  };
}

function makeMilestone(overrides: Partial<Milestone> = {}): Milestone {
  return {
    id: 'mile-1',
    on_chain_id: 1,
    project_id: 'proj-1',
    name: 'Foundation & Subgrade',
    deliverable_description: 'Excavate and compact subgrade.',
    budget_portion: '200000.00',
    disbursed_amount: '50000.00',
    due_date: '2026-06-30',
    status: 'Active',
    physical_progress_pct: 50,
    progress_entry_count: 1,
    latest_progress_note: 'Halfway complete',
    latest_progress_at: '2026-03-01T10:00:00Z',
    has_active_release: false,
    latest_tx_hash: SAMPLE_TX,
    created_at: '2026-01-20T10:00:00Z',
    completed_at: null,
    missed_at: null,
    ...overrides,
  };
}

function makeDoc(entityType: DocumentRecord['entity_type'], id = 'doc-1'): DocumentRecord {
  return {
    id,
    project_id: 'proj-1',
    entity_type: entityType,
    entity_id: 'proj-1',
    file_name: entityType === 'OFFICER_REPORT' ? 'inspection_report.pdf' : 'invoice_01.pdf',
    file_size_bytes: 120_000,
    mime_type: 'application/pdf',
    ipfs_cid: `bafybeilocal${id.replace(/[^a-z0-9]/gi, '')}1234567890abcdef`,
    storage_mode: 'local',
    gateway_url: `/api/v1/documents/${id}/file`,
    fallback_gateway_url: `/api/v1/documents/${id}/file`,
    privacy_notice: 'Evidence is publicly accessible via IPFS.',
    uploaded_by: 'user-contractor',
    uploader: { id: 'user-contractor', full_name: 'Apex Infra', email: 'c@publicfunds.local' },
    created_at: '2026-04-01T10:00:00Z',
  };
}

function makeRelease(overrides: Partial<FundRelease> = {}): FundRelease {
  return {
    id: 'rel-1',
    on_chain_id: 1,
    project_id: 'proj-1',
    milestone_id: 'mile-1',
    contractor_id: 'user-contractor',
    contractor_wallet: CONTRACTOR_WALLET,
    requested_amount: '150000.00',
    approved_amount: '0.00',
    status: 'Pending',
    officer_recommendation: null,
    officer_notes: null,
    rejection_reason: null,
    tx_hash: SAMPLE_TX,
    created_at: '2026-04-02T10:00:00Z',
    verified_at: null,
    decided_at: null,
    contractor: {
      id: 'user-contractor',
      full_name: 'Apex Infra',
      email: 'contractor@publicfunds.local',
    },
    project: {
      id: 'proj-1',
      on_chain_id: 2,
      project_code: 'PRJ-2026-0002',
      name: 'Road fix',
      currency: 'INR',
      status: 'Active',
      assigned_officer_id: 'user-department_officer',
    },
    milestone: {
      id: 'mile-1',
      on_chain_id: 1,
      name: 'Foundation & Subgrade',
      budget_portion: '200000.00',
      disbursed_amount: '50000.00',
      remaining_budget: '150000.00',
      status: 'Active',
    },
    evidence_documents: [makeDoc('FUND_RELEASE_EVIDENCE', 'doc-ev1')],
    officer_report_document: null,
    ...overrides,
  };
}

function makeMockWallet(overrides: Partial<WalletContextValue> = {}): WalletContextValue {
  return {
    hasProvider: true,
    address: CONTRACTOR_WALLET,
    chainId: 31337,
    isConnected: true,
    isConnecting: false,
    isCorrectNetwork: true,
    signingState: 'idle',
    signingActionLabel: null,
    error: null,
    clearError: vi.fn(),
    connect: vi.fn().mockResolvedValue(CONTRACTOR_WALLET),
    disconnect: vi.fn(),
    switchToHardhatNetwork: vi.fn().mockResolvedValue(true),
    requestFundRelease: vi.fn().mockResolvedValue({ txHash: SAMPLE_TX, blockNumber: 45 }),
    recordAuditFinding: vi.fn(),
    ...overrides,
  };
}

function renderWithProviders(
  path: string,
  user: AuthUser,
  walletValue: WalletContextValue = makeMockWallet(),
) {
  return render(
    <ThemeProvider>
      <AuthProvider initialUser={user}>
        <WalletContext.Provider value={walletValue}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/releases/submit" element={<FundReleaseSubmitPage />} />
              <Route path="/releases/review" element={<FundReleaseReviewPage />} />
            </Routes>
          </MemoryRouter>
        </WalletContext.Provider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('Phase 10 fund release helpers & pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('converts decimal strings to exact BigInt minor units and builds canonical evidenceCids', () => {
    expect(decimalStringToMinorUnits('150000')).toBe(15_000_000n);
    expect(decimalStringToMinorUnits('150000.50')).toBe(15_000_050n);
    expect(decimalStringToMinorUnits('99.05')).toBe(9_905n);

    const d1 = { id: 'a', ipfs_cid: 'cid1' };
    const d2 = { id: 'b', ipfs_cid: 'cid2' };
    expect(buildCanonicalEvidenceCids([d1, d2, d1])).toEqual({
      documentIds: ['a', 'b'],
      evidenceCids: 'cid1,cid2',
    });
  });

  it('allows Contractor to upload evidence, sign requestFundRelease via MetaMask, and submit claim', async () => {
    const project = makeProject();
    const milestone = makeMilestone();
    const uploadedDoc = makeDoc('FUND_RELEASE_EVIDENCE', 'doc-ev1');
    const createdRelease = makeRelease();
    const mockWallet = makeMockWallet();

    vi.spyOn(projectService, 'list').mockResolvedValue({
      items: [project],
      total: 1,
      page: 1,
      page_size: 100,
    });
    vi.spyOn(milestoneService, 'listByProject').mockResolvedValue({
      project_id: project.id,
      allocated_budget: '400000.00',
      total_milestone_budget: '200000.00',
      remaining_milestone_budget: '200000.00',
      project_physical_progress_pct: 50,
      items: [milestone],
      total: 1,
    });
    vi.spyOn(fundReleaseService, 'list').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 50,
    });
    vi.spyOn(documentService, 'upload').mockResolvedValue(uploadedDoc);
    const submitSpy = vi.spyOn(fundReleaseService, 'submit').mockResolvedValue(createdRelease);

    renderWithProviders(
      '/releases/submit',
      makeUser('CONTRACTOR', CONTRACTOR_WALLET),
      mockWallet,
    );

    expect(await screen.findByText('Verified & ready')).toBeInTheDocument();
    expect(await screen.findByText('₹1,50,000')).toBeInTheDocument();

    // Fill remaining available milestone budget (150,000)
    fireEvent.click(screen.getByRole('button', { name: /Use full remaining/i }));

    // Upload invoice PDF
    const fileInput = screen.getByLabelText(/Upload invoice, bill, or site photograph/i);
    const pdfFile = new File(['%PDF-1.4\n'], 'invoice_01.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    expect(await screen.findByText('invoice_01.pdf')).toBeInTheDocument();

    // Submit -> signs via MetaMask and posts to Server
    fireEvent.click(screen.getByRole('button', { name: /Sign with MetaMask & submit/i }));

    await waitFor(() => {
      expect(mockWallet.requestFundRelease).toHaveBeenCalledWith({
        projectId: 2,
        milestoneId: 1,
        requestedAmount: 15_000_000n,
        evidenceCids: uploadedDoc.ipfs_cid,
      });
    });

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith({
        milestone_id: 'mile-1',
        requested_amount: '150000.00',
        tx_hash: SAMPLE_TX,
        document_ids: ['doc-ev1'],
      });
    });

    expect(
      await screen.findByText(/Awaiting Department Officer verification/i),
    ).toBeInTheDocument();
  });

  it('allows Department Officer to verify a pending claim and Government Admin to approve or reject', async () => {
    const pendingRelease = makeRelease({ status: 'Pending' });
    const reportDoc = makeDoc('OFFICER_REPORT', 'doc-rep1');
    const verifiedRelease = makeRelease({
      status: 'Pending Admin Decision',
      officer_recommendation: 'Recommended',
      officer_notes: 'Site measurements verified.',
      officer_report_document: reportDoc,
    });

    vi.spyOn(fundReleaseService, 'list').mockResolvedValue({
      items: [pendingRelease],
      total: 1,
      page: 1,
      page_size: 100,
    });
    vi.spyOn(documentService, 'upload').mockResolvedValue(reportDoc);
    const verifySpy = vi.spyOn(fundReleaseService, 'verify').mockResolvedValue(verifiedRelease);

    const { unmount } = renderWithProviders('/releases/review', makeUser('DEPARTMENT_OFFICER'));

    fireEvent.click(await screen.findByRole('button', { name: /Verify claim/i }));
    expect(await screen.findByRole('heading', { name: 'Verify fund release claim' })).toBeInTheDocument();

    // Upload required Officer inspection report
    const reportInput = screen.getByLabelText(/Upload site inspection report/i);
    fireEvent.change(reportInput, {
      target: {
        files: [new File(['%PDF-1.4\n'], 'inspection_report.pdf', { type: 'application/pdf' })],
      },
    });
    expect(await screen.findByText('inspection_report.pdf')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Inspection notes/i), {
      target: { value: 'Site measurements verified.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit verification/i }));

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith('rel-1', {
        recommendation: 'Recommended',
        report_document_id: 'doc-rep1',
        notes: 'Site measurements verified.',
      });
    });

    unmount();

    // Government Admin review & rejection validation + approval
    vi.spyOn(fundReleaseService, 'list').mockResolvedValue({
      items: [verifiedRelease],
      total: 1,
      page: 1,
      page_size: 100,
    });
    const approveSpy = vi.spyOn(fundReleaseService, 'approve').mockResolvedValue({
      ...verifiedRelease,
      status: 'Approved',
      approved_amount: '150000.00',
    });

    renderWithProviders('/releases/review', makeUser('GOVERNMENT_ADMIN'));

    expect(await screen.findByText('Officer: Recommended')).toBeInTheDocument();

    // Test Reject modal requires >= 5 character reason
    fireEvent.click(screen.getByRole('button', { name: /^Reject$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Reject claim/i }));
    expect(
      await screen.findByText(/Enter a clear rejection reason/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Confirm Approval
    fireEvent.click(await screen.findByRole('button', { name: /^Approve$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Confirm approval/i }));

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('rel-1');
    });
    expect(
      await screen.findByText(/anchored FundReleaseApproved on-chain/i),
    ).toBeInTheDocument();
  });
});
