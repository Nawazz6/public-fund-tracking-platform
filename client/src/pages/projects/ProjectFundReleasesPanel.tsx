import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  FileText,
  Plus,
  ReceiptText,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { DocumentPreviewModal } from '@/components/shared/DocumentPreviewModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { formatCurrency, formatDate, truncateHex } from '@/lib/format';
import {
  AdminApproveModal,
  AdminRejectModal,
  OfficerVerifyModal,
} from '@/pages/releases/FundReleaseModals';
import {
  fundReleaseStatusVariant,
  officerRecommendationVariant,
} from '@/pages/releases/fundReleaseStatus';
import { extractApiError } from '@/services/api';
import { fundReleaseService } from '@/services/fundReleaseService';
import type { DocumentRecord } from '@/types/document';
import {
  FUND_RELEASE_STATUSES,
  type FundRelease,
  type FundReleaseStatus,
} from '@/types/fundRelease';
import type { Project } from '@/types/project';

interface FeedbackPayload {
  tone: 'success' | 'danger';
  message: string;
  txHash?: string | null;
}

interface ProjectFundReleasesPanelProps {
  project: Project;
  onProjectChanged: () => void;
  onFeedback: (feedback: FeedbackPayload) => void;
}

type StatusFilter = 'ALL' | FundReleaseStatus;

export function ProjectFundReleasesPanel({
  project,
  onProjectChanged,
  onFeedback,
}: ProjectFundReleasesPanelProps) {
  const { user } = useAuth();
  const isGovAdmin = user?.role === 'GOVERNMENT_ADMIN';
  const isContractor = user?.role === 'CONTRACTOR';
  const isAssignedOfficer =
    user?.role === 'DEPARTMENT_OFFICER' && project.assigned_officer_id === user.id;

  const [releases, setReleases] = useState<FundRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [copiedTxId, setCopiedTxId] = useState<string | null>(null);

  const [verifyTarget, setVerifyTarget] = useState<FundRelease | null>(null);
  const [approveTarget, setApproveTarget] = useState<FundRelease | null>(null);
  const [rejectTarget, setRejectTarget] = useState<FundRelease | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);

  const reqVersionRef = useRef(0);
  const projectIdRef = useRef(project.id);
  projectIdRef.current = project.id;
  const statusFilterRef = useRef<StatusFilter>(statusFilter);
  statusFilterRef.current = statusFilter;

  const fetchReleases = useCallback(async () => {
    const version = reqVersionRef.current + 1;
    reqVersionRef.current = version;
    const targetProjectId = projectIdRef.current;
    const targetFilter = statusFilterRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fundReleaseService.listByProject(targetProjectId, {
        status: targetFilter === 'ALL' ? undefined : targetFilter,
        page: 1,
        page_size: 50,
      });
      if (
        reqVersionRef.current !== version ||
        projectIdRef.current !== targetProjectId ||
        statusFilterRef.current !== targetFilter
      ) {
        return;
      }
      setReleases(response.items);
    } catch (error) {
      if (
        reqVersionRef.current !== version ||
        projectIdRef.current !== targetProjectId ||
        statusFilterRef.current !== targetFilter
      ) {
        return;
      }
      const parsed = extractApiError(error, 'Failed to load fund release history.');
      setLoadError(parsed.message);
    } finally {
      if (
        reqVersionRef.current === version &&
        projectIdRef.current === targetProjectId &&
        statusFilterRef.current === targetFilter
      ) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchReleases();
    return () => {
      reqVersionRef.current += 1;
    };
  }, [project.id, statusFilter, fetchReleases]);

  async function handleCopyTx(releaseId: string, txHash: string) {
    try {
      await navigator.clipboard.writeText(txHash);
      setCopiedTxId(releaseId);
      window.setTimeout(() => setCopiedTxId(null), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  }

  function handleMutationCompleted(updated: FundRelease, message: string) {
    onFeedback({
      tone: 'success',
      message,
      txHash: updated.tx_hash,
    });
    void fetchReleases();
    onProjectChanged();
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Fund release ledger &amp; history</CardTitle>
            <CardDescription>
              All submitted, verified, approved, and permanently retained rejected release claims
              for this project.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value as StatusFilter)}
            >
              <SelectTrigger className="w-[200px]" aria-label="Filter fund releases by status">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All statuses</SelectItem>
                {FUND_RELEASE_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {st}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void fetchReleases()}
              disabled={loading}
            >
              <RefreshCw
                className={loading ? 'size-3.5 animate-spin' : 'size-3.5'}
                aria-hidden="true"
              />
              Refresh
            </Button>

            {isContractor && project.status === 'Active' ? (
              <Button size="sm" asChild>
                <Link to={`/releases/submit?projectId=${project.id}`}>
                  <Plus className="size-4" aria-hidden="true" />
                  Request funds
                </Link>
              </Button>
            ) : null}
          </div>
        </CardHeader>

        <CardContent>
          {loadError ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <AlertCircle className="size-6 text-danger" aria-hidden="true" />
              <p className="text-sm text-danger">{loadError}</p>
              <Button variant="secondary" size="sm" onClick={() => void fetchReleases()}>
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <Skeleton className="h-28 w-full rounded-lg" />
              <Skeleton className="h-28 w-full rounded-lg" />
            </div>
          ) : releases.length === 0 ? (
            <EmptyState
              icon={ReceiptText}
              title={
                statusFilter !== 'ALL'
                  ? 'No matching fund releases'
                  : 'No fund release requests yet'
              }
              description={
                statusFilter !== 'ALL'
                  ? 'No fund release claims match the selected status filter.'
                  : isContractor && project.status === 'Active'
                    ? 'Submit a fund release request against an active milestone using your MetaMask wallet and IPFS evidence.'
                    : 'Contractor fund release submissions, Officer verifications, and Government Admin decisions will appear here.'
              }
              action={
                statusFilter !== 'ALL' ? (
                  <Button variant="secondary" size="sm" onClick={() => setStatusFilter('ALL')}>
                    Show all statuses
                  </Button>
                ) : isContractor && project.status === 'Active' ? (
                  <Button size="sm" asChild>
                    <Link to={`/releases/submit?projectId=${project.id}`}>
                      <Plus className="size-4" aria-hidden="true" />
                      Request fund release
                    </Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="flex flex-col gap-3.5">
              {releases.map((rel) => {
                const canOfficerVerify =
                  isAssignedOfficer &&
                  project.status === 'Active' &&
                  (rel.status === 'Pending' || rel.status === 'Under Review');
                const canAdminDecide =
                  isGovAdmin &&
                  project.status === 'Active' &&
                  rel.status === 'Pending Admin Decision';
                const canContractorResubmit =
                  isContractor && project.status === 'Active' && rel.status === 'Rejected';

                return (
                  <div
                    key={rel.id}
                    className="flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-muted-foreground/30"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">
                            {rel.milestone?.name ?? 'Milestone'}
                          </span>
                          {rel.on_chain_id !== null ? (
                            <span className="font-mono text-xs text-muted-foreground">
                              Claim #{rel.on_chain_id}
                            </span>
                          ) : null}
                          <Badge variant={fundReleaseStatusVariant(rel.status)}>{rel.status}</Badge>
                          {rel.officer_recommendation ? (
                            <Badge
                              variant={officerRecommendationVariant(rel.officer_recommendation)}
                            >
                              Officer: {rel.officer_recommendation}
                            </Badge>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                          <span>{rel.contractor?.full_name ?? 'Contractor'}</span>
                          <span>·</span>
                          <span className="font-mono">
                            {truncateHex(rel.contractor_wallet, 8, 6)}
                          </span>
                          <span>·</span>
                          <span className="tabular-nums">Submitted {formatDate(rel.created_at)}</span>
                          {rel.decided_at ? (
                            <>
                              <span>·</span>
                              <span className="tabular-nums">
                                Decided {formatDate(rel.decided_at)}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-0.5 tabular-nums">
                        <span className="text-base font-medium text-foreground">
                          {formatCurrency(rel.requested_amount, project.currency)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {rel.status === 'Approved'
                            ? `Approved ${formatCurrency(rel.approved_amount, project.currency)}`
                            : 'Requested'}
                        </span>
                      </div>
                    </div>

                    {rel.officer_notes ? (
                      <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-subtle">
                        <span className="font-medium text-foreground">Officer notes: </span>
                        {rel.officer_notes}
                      </div>
                    ) : null}

                    {rel.status === 'Rejected' && rel.rejection_reason ? (
                      <div className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                        <span className="font-medium">Rejection reason: </span>
                        {rel.rejection_reason}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {rel.evidence_documents.map((doc) => (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            className="inline-flex items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted"
                          >
                            <FileText
                              className="size-3.5 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span className="max-w-[160px] truncate">{doc.file_name}</span>
                            <Eye className="size-3 text-muted-foreground" aria-hidden="true" />
                          </button>
                        ))}

                        {rel.officer_report_document ? (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(rel.officer_report_document)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-accent/30 bg-accent/5 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-accent/10"
                          >
                            <ClipboardCheck className="size-3.5 text-accent" aria-hidden="true" />
                            <span className="max-w-[170px] truncate">
                              Report: {rel.officer_report_document.file_name}
                            </span>
                            <Eye className="size-3 text-muted-foreground" aria-hidden="true" />
                          </button>
                        ) : null}

                        {rel.tx_hash ? (
                          <button
                            type="button"
                            onClick={() => void handleCopyTx(rel.id, rel.tx_hash!)}
                            title={rel.tx_hash}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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

                      <div className="flex flex-wrap items-center gap-2">
                        {canOfficerVerify ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => setVerifyTarget(rel)}
                          >
                            <ClipboardCheck className="size-3.5" aria-hidden="true" />
                            Verify claim
                          </Button>
                        ) : null}

                        {canAdminDecide ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setRejectTarget(rel)}
                              className="text-danger hover:text-danger"
                            >
                              <XCircle className="size-3.5" aria-hidden="true" />
                              Reject
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setApproveTarget(rel)}
                            >
                              <CheckCircle2 className="size-3.5" aria-hidden="true" />
                              Approve
                            </Button>
                          </>
                        ) : null}

                        {canContractorResubmit ? (
                          <Button variant="secondary" size="sm" asChild>
                            <Link
                              to={`/releases/submit?projectId=${project.id}&milestoneId=${rel.milestone_id}`}
                            >
                              Resubmit claim
                              <ArrowUpRight className="size-3.5" aria-hidden="true" />
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <OfficerVerifyModal
        release={verifyTarget}
        open={Boolean(verifyTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setVerifyTarget(null);
        }}
        onCompleted={(updated, actionLabel) => {
          setVerifyTarget(null);
          handleMutationCompleted(updated, `Fund release ${actionLabel}.`);
        }}
      />

      <AdminApproveModal
        release={approveTarget}
        open={Boolean(approveTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setApproveTarget(null);
        }}
        onApproved={(updated) => {
          setApproveTarget(null);
          handleMutationCompleted(
            updated,
            `Approved fund release of ${formatCurrency(updated.approved_amount, project.currency)} and anchored FundReleaseApproved on-chain.`,
          );
        }}
      />

      <AdminRejectModal
        release={rejectTarget}
        open={Boolean(rejectTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setRejectTarget(null);
        }}
        onRejected={(updated) => {
          setRejectTarget(null);
          handleMutationCompleted(
            updated,
            'Rejected fund release and anchored FundReleaseRejected on-chain (retained in audit history).',
          );
        }}
      />

      <DocumentPreviewModal
        document={previewDoc}
        open={Boolean(previewDoc)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPreviewDoc(null);
        }}
      />
    </>
  );
}
