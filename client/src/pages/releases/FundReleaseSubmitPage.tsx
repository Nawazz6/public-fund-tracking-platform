import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FileText,
  Landmark,
  Loader2,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { BudgetAmountInput } from '@/components/shared/BudgetAmountInput';
import { DocumentPreviewModal } from '@/components/shared/DocumentPreviewModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { EvidenceCard } from '@/components/shared/EvidenceCard';
import { EvidenceUploadZone } from '@/components/shared/EvidenceUploadZone';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { formatCurrency, formatDate, toNumber, truncateHex } from '@/lib/format';
import {
  fundReleaseStatusVariant,
  officerRecommendationVariant,
} from '@/pages/releases/fundReleaseStatus';
import { extractApiError } from '@/services/api';
import {
  buildCanonicalEvidenceCids,
  decimalStringToMinorUnits,
  fundReleaseService,
} from '@/services/fundReleaseService';
import { milestoneService } from '@/services/milestoneService';
import { projectService } from '@/services/projectService';
import type { DocumentRecord } from '@/types/document';
import type { FundRelease } from '@/types/fundRelease';
import type { Milestone } from '@/types/milestone';
import type { Project } from '@/types/project';
import { EXPECTED_CHAIN_ID, EXPECTED_NETWORK_NAME } from '@/wallet/types';
import { useWallet } from '@/wallet/useWallet';

interface MinedSubmissionRecovery {
  txHash: string;
  milestoneId: string;
  requestedAmountFixed: string;
  documentIds: string[];
}

export function FundReleaseSubmitPage() {
  const { user } = useAuth();
  const wallet = useWallet();
  const [searchParams] = useSearchParams();
  // Changes on every navigation, so opening an alert while already here reloads the history.
  const { key: navigationKey } = useLocation();

  const initialProjectParam = searchParams.get('projectId') ?? '';
  const initialMilestoneParam = searchParams.get('milestoneId') ?? '';

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [selectedProjectId, setSelectedProjectId] = useState(initialProjectParam);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [milestonesLoading, setMilestonesLoading] = useState(false);
  const [milestonesError, setMilestonesError] = useState<string | null>(null);

  const [selectedMilestoneId, setSelectedMilestoneId] = useState(initialMilestoneParam);
  const [requestedAmount, setRequestedAmount] = useState('');
  const [attachedDocs, setAttachedDocs] = useState<DocumentRecord[]>([]);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<{
    message: string;
    txHash: string | null;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingRecovery, setPendingRecovery] = useState<MinedSubmissionRecovery | null>(null);

  const [history, setHistory] = useState<FundRelease[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [copiedTxId, setCopiedTxId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);

  const projectsReqRef = useRef(0);
  const milestonesReqRef = useRef(0);
  const historyReqRef = useRef(0);

  const selectedProject = useMemo(
    () => projects.find((item) => item.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );

  const selectedMilestone = useMemo(
    () => milestones.find((item) => item.id === selectedMilestoneId) ?? null,
    [milestones, selectedMilestoneId],
  );

  const currency = selectedProject?.currency ?? 'INR';

  const milestoneRemainingBudget = useMemo(() => {
    if (!selectedMilestone) return 0;
    return Math.max(
      0,
      toNumber(selectedMilestone.budget_portion) - toNumber(selectedMilestone.disbursed_amount),
    );
  }, [selectedMilestone]);

  const registeredWallet = user?.wallet_address?.trim() || null;
  const walletMatchesProfile =
    Boolean(registeredWallet && wallet.address) &&
    registeredWallet!.toLowerCase() === wallet.address!.toLowerCase();

  const loadProjects = useCallback(async () => {
    const version = projectsReqRef.current + 1;
    projectsReqRef.current = version;
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const response = await projectService.list({ status: 'Active', page: 1, page_size: 100 });
      if (projectsReqRef.current !== version) return;
      setProjects(response.items);
      setSelectedProjectId((prev) => {
        if (prev && response.items.some((item) => item.id === prev)) return prev;
        return response.items[0]?.id ?? '';
      });
    } catch (err) {
      if (projectsReqRef.current !== version) return;
      const parsed = extractApiError(err, 'Failed to load active projects.');
      setProjectsError(parsed.message);
    } finally {
      if (projectsReqRef.current === version) {
        setProjectsLoading(false);
      }
    }
  }, []);

  const loadMilestones = useCallback(async (projectId: string) => {
    const version = milestonesReqRef.current + 1;
    milestonesReqRef.current = version;
    if (!projectId) {
      setMilestones([]);
      setSelectedMilestoneId('');
      return;
    }

    setMilestonesLoading(true);
    setMilestonesError(null);
    try {
      const response = await milestoneService.listByProject(projectId);
      if (milestonesReqRef.current !== version) return;
      setMilestones(response.items);
      setSelectedMilestoneId((prev) => {
        if (prev && response.items.some((m) => m.id === prev)) return prev;
        const firstEligible = response.items.find(
          (m) =>
            m.status !== 'Completed' &&
            !m.has_active_release &&
            toNumber(m.budget_portion) - toNumber(m.disbursed_amount) > 0,
        );
        return firstEligible?.id ?? response.items[0]?.id ?? '';
      });
    } catch (err) {
      if (milestonesReqRef.current !== version) return;
      const parsed = extractApiError(err, 'Failed to load project milestones.');
      setMilestonesError(parsed.message);
    } finally {
      if (milestonesReqRef.current === version) {
        setMilestonesLoading(false);
      }
    }
  }, []);

  const loadHistory = useCallback(async () => {
    const version = historyReqRef.current + 1;
    historyReqRef.current = version;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = await fundReleaseService.list({ page: 1, page_size: 50 });
      if (historyReqRef.current !== version) return;
      setHistory(response.items);
    } catch (err) {
      if (historyReqRef.current !== version) return;
      const parsed = extractApiError(err, 'Failed to load your fund release history.');
      setHistoryError(parsed.message);
    } finally {
      if (historyReqRef.current === version) {
        setHistoryLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadProjects();
    return () => {
      projectsReqRef.current += 1;
      milestonesReqRef.current += 1;
      historyReqRef.current += 1;
    };
  }, [loadProjects]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, navigationKey]);

  useEffect(() => {
    void loadMilestones(selectedProjectId);
  }, [selectedProjectId, loadMilestones]);

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleCopyTx(key: string, txHash: string) {
    try {
      await navigator.clipboard.writeText(txHash);
      setCopiedTxId(key);
      window.setTimeout(() => setCopiedTxId(null), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  }

  async function handleRetryMinedRecovery() {
    if (!pendingRecovery) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await fundReleaseService.submit({
        milestone_id: pendingRecovery.milestoneId,
        requested_amount: pendingRecovery.requestedAmountFixed,
        tx_hash: pendingRecovery.txHash,
        document_ids: pendingRecovery.documentIds,
      });
      setPendingRecovery(null);
      setRequestedAmount('');
      setAttachedDocs([]);
      setSuccessBanner({
        message: `Submitted fund release request for ${formatCurrency(created.requested_amount, currency)}. Now awaiting Department Officer verification.`,
        txHash: created.tx_hash,
      });
      await Promise.all([loadMilestones(selectedProjectId), loadHistory()]);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to record signed fund release on the Server.');
      setSubmitError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setSuccessBanner(null);

    const nextErrors: Record<string, string> = {};
    if (!selectedProject) {
      nextErrors.project = 'Select an active project.';
    } else if (selectedProject.on_chain_id === null) {
      nextErrors.project = 'Selected project has not been anchored on-chain yet.';
    }

    if (!selectedMilestone) {
      nextErrors.milestone = 'Select an eligible milestone.';
    } else if (selectedMilestone.on_chain_id === null) {
      nextErrors.milestone = 'Selected milestone has not been anchored on-chain yet.';
    } else if (selectedMilestone.status === 'Completed') {
      nextErrors.milestone = 'Completed milestones cannot accept new fund release requests.';
    } else if (selectedMilestone.has_active_release) {
      nextErrors.milestone =
        'An unresolved fund release request is already in progress for this milestone.';
    }

    const numericAmount = Number(requestedAmount);
    if (!requestedAmount.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      nextErrors.requested_amount = 'Enter a positive disbursement amount.';
    } else if (selectedMilestone && numericAmount > milestoneRemainingBudget) {
      nextErrors.requested_amount = `Amount exceeds remaining milestone budget (${formatCurrency(milestoneRemainingBudget, currency)}).`;
    }

    if (attachedDocs.length === 0) {
      nextErrors.documents =
        'Upload at least one supporting evidence file (invoice, bill, or site photo).';
    }

    if (!registeredWallet) {
      setSubmitError(
        'Your Contractor profile does not have a registered Ethereum wallet address. Ask the Platform Admin to link your wallet under Users.',
      );
      return;
    }

    if (
      wallet.isConnected &&
      wallet.address &&
      wallet.address.toLowerCase() !== registeredWallet.toLowerCase()
    ) {
      setSubmitError(
        `Connected MetaMask account (${truncateHex(wallet.address, 8, 6)}) does not match your registered Contractor wallet (${truncateHex(registeredWallet, 8, 6)}). Switch accounts in MetaMask.`,
      );
      return;
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    const amountFixed = numericAmount.toFixed(2);
    const minorUnits = decimalStringToMinorUnits(amountFixed);
    const { documentIds, evidenceCids } = buildCanonicalEvidenceCids(attachedDocs);

    let minedTxHash: string | null = null;
    try {
      const activeWalletAddress = wallet.isConnected ? wallet.address : await wallet.connect();
      if (!activeWalletAddress) {
        throw new Error('Connect your MetaMask wallet before signing the fund release request.');
      }
      if (activeWalletAddress.toLowerCase() !== registeredWallet.toLowerCase()) {
        throw new Error(
          `Connected MetaMask account (${truncateHex(activeWalletAddress, 8, 6)}) does not match your registered Contractor wallet (${truncateHex(registeredWallet, 8, 6)}). Switch accounts in MetaMask.`,
        );
      }

      const txResult = await wallet.requestFundRelease({
        projectId: selectedProject!.on_chain_id!,
        milestoneId: selectedMilestone!.on_chain_id!,
        requestedAmount: minorUnits,
        evidenceCids,
      });
      minedTxHash = txResult.txHash;

      const created = await fundReleaseService.submit({
        milestone_id: selectedMilestone!.id,
        requested_amount: amountFixed,
        tx_hash: txResult.txHash,
        document_ids: documentIds,
      });

      setPendingRecovery(null);
      setRequestedAmount('');
      setAttachedDocs([]);
      setSuccessBanner({
        message: `Submitted fund release request of ${formatCurrency(created.requested_amount, currency)} for "${selectedMilestone!.name}". Awaiting Department Officer verification.`,
        txHash: created.tx_hash,
      });
      await Promise.all([loadMilestones(selectedProject!.id), loadHistory()]);
    } catch (err) {
      if (minedTxHash && selectedMilestone) {
        setPendingRecovery({
          txHash: minedTxHash,
          milestoneId: selectedMilestone.id,
          requestedAmountFixed: amountFixed,
          documentIds,
        });
      }
      const parsed = extractApiError(err, 'Failed to submit fund release request.');
      setSubmitError(parsed.message);
      if (Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors(parsed.fieldErrors);
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handlePreloadResubmission(rel: FundRelease) {
    setSelectedProjectId(rel.project_id);
    setSelectedMilestoneId(rel.milestone_id);
    setRequestedAmount(String(Math.floor(toNumber(rel.requested_amount))));
    setAttachedDocs([]);
    setFieldErrors({});
    setSubmitError(null);
    setSuccessBanner(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Fund requests"
        description="Submit milestone disbursement claims anchored via MetaMask and IPFS evidence, and track verification and approval status."
      />

      {/* Wallet status readiness strip */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-accent">
              <Wallet className="size-4" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-0.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">
                  Contractor signing wallet
                </span>
                {!registeredWallet ? (
                  <Badge variant="danger">No wallet registered on profile</Badge>
                ) : !wallet.isConnected ? (
                  <Badge variant="outline">MetaMask disconnected</Badge>
                ) : !wallet.isCorrectNetwork ? (
                  <Badge variant="warning">Wrong network</Badge>
                ) : walletMatchesProfile ? (
                  <Badge variant="success">Verified &amp; ready</Badge>
                ) : (
                  <Badge variant="danger">Account mismatch</Badge>
                )}
              </div>
              <p className="text-muted-foreground">
                Registered wallet:{' '}
                <code className="font-mono text-foreground">
                  {registeredWallet ? truncateHex(registeredWallet, 10, 8) : 'Not assigned'}
                </code>
                {wallet.address ? (
                  <>
                    {' '}
                    · Connected MetaMask:{' '}
                    <code className="font-mono text-foreground">
                      {truncateHex(wallet.address, 10, 8)}
                    </code>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!wallet.isConnected ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!wallet.hasProvider || wallet.isConnecting}
                onClick={() => void wallet.connect()}
              >
                {wallet.isConnecting ? 'Connecting…' : 'Connect MetaMask'}
              </Button>
            ) : !wallet.isCorrectNetwork ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void wallet.switchToHardhatNetwork()}
              >
                Switch to {EXPECTED_NETWORK_NAME} ({EXPECTED_CHAIN_ID})
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {successBanner ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-foreground"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
            <span>{successBanner.message}</span>
          </div>
          {successBanner.txHash ? (
            <button
              type="button"
              onClick={() => void handleCopyTx('banner', successBanner.txHash!)}
              className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 font-mono text-xs text-subtle hover:text-foreground"
            >
              <span>{truncateHex(successBanner.txHash, 10, 6)}</span>
              {copiedTxId === 'banner' ? (
                <Check className="size-3.5 text-success" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
            </button>
          ) : null}
        </div>
      ) : null}

      {pendingRecovery ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-foreground"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <p className="font-medium">
                On-chain transaction mined ({truncateHex(pendingRecovery.txHash, 10, 6)})
              </p>
              <p className="mt-0.5 text-subtle">
                Your MetaMask signature succeeded, but saving to the Server did not complete. Retry
                recording without signing again.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={submitting}
            onClick={() => void handleRetryMinedRecovery()}
          >
            {submitting ? 'Recording…' : 'Retry recording transaction'}
          </Button>
        </div>
      ) : null}

      {/* Submission Form */}
      <Card>
        <CardHeader>
          <CardTitle>Submit fund release request</CardTitle>
          <CardDescription>
            Select an active project milestone, upload supporting invoices or site photographs to
            IPFS, and sign <code className="font-mono text-xs">requestFundRelease</code> in
            MetaMask.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {projectsError ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <AlertCircle className="size-6 text-danger" aria-hidden="true" />
              <p className="text-sm text-danger">{projectsError}</p>
              <Button variant="secondary" size="sm" onClick={() => void loadProjects()}>
                Retry
              </Button>
            </div>
          ) : projectsLoading ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <Skeleton className="h-10 w-full rounded-md" />
              <Skeleton className="h-10 w-full rounded-md" />
              <Skeleton className="h-32 w-full rounded-md" />
            </div>
          ) : projects.length === 0 ? (
            <EmptyState
              icon={Landmark}
              title="No active projects available"
              description="Fund release claims can be submitted once a Government Admin activates a project and its Department Officer defines milestones."
            />
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-5">
              {submitError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="release-project-select">Active project</Label>
                  <Select
                    value={selectedProjectId}
                    onValueChange={(value) => {
                      setSelectedProjectId(value);
                      setSelectedMilestoneId('');
                      setAttachedDocs([]);
                      clearFieldError('project');
                      clearFieldError('milestone');
                    }}
                    disabled={submitting}
                  >
                    <SelectTrigger
                      id="release-project-select"
                      aria-invalid={Boolean(fieldErrors.project)}
                    >
                      <SelectValue placeholder="Choose an active project" />
                    </SelectTrigger>
                    <SelectContent>
                      {projects.map((proj) => (
                        <SelectItem key={proj.id} value={proj.id}>
                          {proj.name} ({proj.project_code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldErrors.project ? (
                    <p className="text-xs text-danger">{fieldErrors.project}</p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="release-milestone-select">Project milestone</Label>
                  {milestonesLoading ? (
                    <Skeleton className="h-9 w-full rounded-md" />
                  ) : milestonesError ? (
                    <p className="text-xs text-danger">{milestonesError}</p>
                  ) : (
                    <Select
                      value={selectedMilestoneId}
                      onValueChange={(value) => {
                        setSelectedMilestoneId(value);
                        clearFieldError('milestone');
                        clearFieldError('requested_amount');
                      }}
                      disabled={submitting || milestones.length === 0}
                    >
                      <SelectTrigger
                        id="release-milestone-select"
                        aria-invalid={Boolean(fieldErrors.milestone)}
                      >
                        <SelectValue
                          placeholder={
                            milestones.length === 0
                              ? 'No milestones defined on this project yet'
                              : 'Choose a milestone'
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {milestones.map((mile) => {
                          const rem = Math.max(
                            0,
                            toNumber(mile.budget_portion) - toNumber(mile.disbursed_amount),
                          );
                          const statusNote =
                            mile.status === 'Completed'
                              ? 'Completed'
                              : mile.has_active_release
                                ? 'Claim pending'
                                : `${formatCurrency(rem, currency)} remaining`;
                          return (
                            <SelectItem key={mile.id} value={mile.id}>
                              {mile.name} — {statusNote}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  )}
                  {fieldErrors.milestone ? (
                    <p className="text-xs text-danger">{fieldErrors.milestone}</p>
                  ) : null}
                </div>
              </div>

              {selectedMilestone ? (
                <div className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-4">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">Milestone budget</span>
                    <span className="text-sm font-medium tabular-nums text-foreground">
                      {formatCurrency(selectedMilestone.budget_portion, currency)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">Approved so far</span>
                    <span className="text-sm font-medium tabular-nums text-foreground">
                      {formatCurrency(selectedMilestone.disbursed_amount, currency)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">Available to request</span>
                    <span className="text-sm font-medium tabular-nums text-accent">
                      {formatCurrency(milestoneRemainingBudget, currency)}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">Milestone state</span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          selectedMilestone.status === 'Completed'
                            ? 'success'
                            : selectedMilestone.status === 'Missed/Overdue'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {selectedMilestone.status}
                      </Badge>
                      {selectedMilestone.has_active_release ? (
                        <Badge variant="warning">Active request pending</Badge>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="release-amount-input">Requested amount ({currency})</Label>
                  {selectedMilestone && milestoneRemainingBudget > 0 ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setRequestedAmount(String(Math.floor(milestoneRemainingBudget)));
                        clearFieldError('requested_amount');
                      }}
                      className="text-xs text-accent hover:underline disabled:opacity-50"
                    >
                      Use full remaining ({formatCurrency(milestoneRemainingBudget, currency)})
                    </button>
                  ) : null}
                </div>
                <BudgetAmountInput
                  id="release-amount-input"
                  value={requestedAmount}
                  onChange={(next) => {
                    setRequestedAmount(next);
                    clearFieldError('requested_amount');
                  }}
                  currency={currency}
                  max={
                    milestoneRemainingBudget > 0 ? Math.floor(milestoneRemainingBudget) : undefined
                  }
                  disabled={submitting}
                  invalid={Boolean(fieldErrors.requested_amount)}
                  placeholder="e.g. 50000"
                />
                {fieldErrors.requested_amount ? (
                  <p className="text-xs text-danger">{fieldErrors.requested_amount}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-2.5">
                <Label>Supporting evidence documents ({attachedDocs.length})</Label>
                <EvidenceUploadZone
                  entityType="FUND_RELEASE_EVIDENCE"
                  projectId={selectedProjectId || null}
                  disabled={submitting || !selectedProjectId}
                  label="Upload invoice, bill, or site photograph"
                  helperText="Attach one or more PDF, JPEG, or PNG files (max 15 MB each). Their IPFS CIDs will be signed on-chain."
                  onUploaded={(doc) => {
                    setAttachedDocs((prev) =>
                      prev.some((item) => item.id === doc.id) ? prev : [...prev, doc],
                    );
                    clearFieldError('documents');
                  }}
                />
                {fieldErrors.documents ? (
                  <p className="text-xs text-danger">{fieldErrors.documents}</p>
                ) : null}

                {attachedDocs.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {attachedDocs.map((doc) => (
                      <EvidenceCard
                        key={doc.id}
                        document={doc}
                        onPreview={setPreviewDoc}
                        onRemove={
                          submitting
                            ? undefined
                            : (target) =>
                                setAttachedDocs((prev) =>
                                  prev.filter((item) => item.id !== target.id),
                                )
                        }
                      />
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <span className="text-xs text-muted-foreground">
                  Partial releases are supported up to the milestone&apos;s remaining budget. Only
                  one active claim is permitted per milestone at a time.
                </span>
                <Button
                  type="submit"
                  disabled={
                    submitting ||
                    !selectedProject ||
                    !selectedMilestone ||
                    Boolean(selectedMilestone.has_active_release) ||
                    selectedMilestone.status === 'Completed' ||
                    milestoneRemainingBudget <= 0
                  }
                >
                  {submitting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                      Signing &amp; submitting…
                    </>
                  ) : (
                    <>
                      <Wallet className="size-4" aria-hidden="true" />
                      Sign with MetaMask &amp; submit
                    </>
                  )}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Contractor's Own Fund Release History */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>My fund release requests</CardTitle>
            <CardDescription>
              Status of every disbursement claim submitted by your account, including permanently
              retained rejected claims.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void loadHistory()}
            disabled={historyLoading}
          >
            <RefreshCw
              className={historyLoading ? 'size-3.5 animate-spin' : 'size-3.5'}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </CardHeader>

        <CardContent>
          {historyError ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <AlertCircle className="size-6 text-danger" aria-hidden="true" />
              <p className="text-sm text-danger">{historyError}</p>
              <Button variant="secondary" size="sm" onClick={() => void loadHistory()}>
                Retry
              </Button>
            </div>
          ) : historyLoading ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ) : history.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="No submitted fund requests yet"
              description="Once you sign and submit a milestone claim above, its live verification and approval status will appear here."
            />
          ) : (
            <div className="flex flex-col gap-3.5">
              {history.map((rel) => {
                const relCurrency = rel.project?.currency ?? 'INR';
                return (
                  <div
                    key={rel.id}
                    className="flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-muted-foreground/30"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/projects/${rel.project_id}/manage`}
                            className="text-sm font-medium text-foreground hover:text-accent"
                          >
                            {rel.project?.name ?? 'Project'}
                          </Link>
                          <span className="text-xs text-muted-foreground">·</span>
                          <span className="text-sm text-foreground">
                            {rel.milestone?.name ?? 'Milestone'}
                          </span>
                          <Badge variant={fundReleaseStatusVariant(rel.status)}>{rel.status}</Badge>
                          {rel.officer_recommendation ? (
                            <Badge
                              variant={officerRecommendationVariant(rel.officer_recommendation)}
                            >
                              Officer: {rel.officer_recommendation}
                            </Badge>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
                          <span>Submitted {formatDate(rel.created_at)}</span>
                          {rel.decided_at ? (
                            <>
                              <span>·</span>
                              <span>Decided {formatDate(rel.decided_at)}</span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-0.5 tabular-nums">
                        <span className="text-base font-medium text-foreground">
                          {formatCurrency(rel.requested_amount, relCurrency)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {rel.status === 'Approved'
                            ? `Approved ${formatCurrency(rel.approved_amount, relCurrency)}`
                            : 'Requested'}
                        </span>
                      </div>
                    </div>

                    {rel.status === 'Rejected' && rel.rejection_reason ? (
                      <div className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                        <span className="font-medium">Rejection reason: </span>
                        {rel.rejection_reason}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {rel.evidence_documents.map((doc) => (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            className="inline-flex items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-1 text-xs text-foreground hover:bg-muted"
                          >
                            <FileText
                              className="size-3.5 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span className="max-w-[160px] truncate">{doc.file_name}</span>
                            <Eye className="size-3 text-muted-foreground" aria-hidden="true" />
                          </button>
                        ))}
                        {rel.tx_hash ? (
                          <button
                            type="button"
                            onClick={() => void handleCopyTx(rel.id, rel.tx_hash!)}
                            title={rel.tx_hash}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <span>{truncateHex(rel.tx_hash, 8, 6)}</span>
                            {copiedTxId === rel.id ? (
                              <Check className="size-3 text-success" aria-hidden="true" />
                            ) : (
                              <Copy className="size-3" aria-hidden="true" />
                            )}
                          </button>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2">
                        {rel.status === 'Rejected' && rel.project?.status === 'Active' ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => handlePreloadResubmission(rel)}
                          >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            Prepare resubmission
                          </Button>
                        ) : null}
                        <Button variant="ghost" size="sm" asChild>
                          <Link to={`/projects/${rel.project_id}/manage`}>
                            Project
                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <DocumentPreviewModal
        document={previewDoc}
        open={Boolean(previewDoc)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPreviewDoc(null);
        }}
      />
    </div>
  );
}
