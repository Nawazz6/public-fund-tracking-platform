import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  FileText,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { DocumentPreviewModal } from '@/components/shared/DocumentPreviewModal';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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

type QueueFilter = 'ACTIONABLE' | 'ALL' | FundReleaseStatus;

export function FundReleaseReviewPage() {
  // Changes on every navigation, so opening an alert while already here reloads the queue.
  const { key: navigationKey } = useLocation();
  const { user } = useAuth();
  const isOfficer = user?.role === 'DEPARTMENT_OFFICER';
  const isGovAdmin = user?.role === 'GOVERNMENT_ADMIN';

  const [allReleases, setAllReleases] = useState<FundRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<QueueFilter>('ACTIONABLE');
  const [feedback, setFeedback] = useState<{ message: string; txHash: string | null } | null>(null);
  const [copiedTxId, setCopiedTxId] = useState<string | null>(null);

  const [verifyTarget, setVerifyTarget] = useState<FundRelease | null>(null);
  const [approveTarget, setApproveTarget] = useState<FundRelease | null>(null);
  const [rejectTarget, setRejectTarget] = useState<FundRelease | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);

  const reqVersionRef = useRef(0);

  const fetchQueue = useCallback(async () => {
    const version = reqVersionRef.current + 1;
    reqVersionRef.current = version;
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fundReleaseService.list({ page: 1, page_size: 100 });
      if (reqVersionRef.current !== version) return;
      setAllReleases(response.items);
    } catch (err) {
      if (reqVersionRef.current !== version) return;
      const parsed = extractApiError(err, 'Failed to load fund release queue.');
      setLoadError(parsed.message);
    } finally {
      if (reqVersionRef.current === version) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchQueue();
    return () => {
      reqVersionRef.current += 1;
    };
  }, [fetchQueue, navigationKey]);

  const counts = useMemo(() => {
    let officerActionable = 0;
    let adminActionable = 0;
    let approved = 0;
    let rejected = 0;
    for (const rel of allReleases) {
      const projectActive = rel.project?.status === 'Active';
      if (projectActive && (rel.status === 'Pending' || rel.status === 'Under Review')) {
        officerActionable += 1;
      }
      if (projectActive && rel.status === 'Pending Admin Decision') {
        adminActionable += 1;
      }
      if (rel.status === 'Approved') approved += 1;
      if (rel.status === 'Rejected') rejected += 1;
    }
    return { officerActionable, adminActionable, approved, rejected };
  }, [allReleases]);

  const visibleReleases = useMemo(() => {
    if (filter === 'ALL') return allReleases;
    if (filter === 'ACTIONABLE') {
      return allReleases.filter((rel) => {
        if (rel.project?.status !== 'Active') return false;
        if (isOfficer) {
          return rel.status === 'Pending' || rel.status === 'Under Review';
        }
        return rel.status === 'Pending Admin Decision';
      });
    }
    return allReleases.filter((rel) => rel.status === filter);
  }, [allReleases, filter, isOfficer]);

  async function handleCopyTx(key: string, txHash: string) {
    try {
      await navigator.clipboard.writeText(txHash);
      setCopiedTxId(key);
      window.setTimeout(() => setCopiedTxId(null), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={isOfficer ? 'Verifications' : 'Fund release approvals'}
        description={
          isOfficer
            ? 'Inspect Contractor claims on your assigned projects, upload your site inspection report to IPFS, and anchor OfficerVerified on-chain.'
            : 'Review Officer-verified milestone disbursement claims, inspect IPFS evidence and inspection reports, and approve or reject on-chain.'
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">
              {isOfficer ? 'Awaiting your verification' : 'Awaiting your decision'}
            </span>
            <span className="text-2xl font-medium tabular-nums text-accent">
              {loading ? '—' : isOfficer ? counts.officerActionable : counts.adminActionable}
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">
              {isOfficer ? 'Pending Admin decision' : 'In Officer verification'}
            </span>
            <span className="text-2xl font-medium tabular-nums text-subtle">
              {loading ? '—' : isOfficer ? counts.adminActionable : counts.officerActionable}
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Approved releases</span>
            <span className="text-2xl font-medium tabular-nums text-success">
              {loading ? '—' : counts.approved}
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Rejected (retained)</span>
            <span className="text-2xl font-medium tabular-nums text-danger">
              {loading ? '—' : counts.rejected}
            </span>
          </CardContent>
        </Card>
      </div>

      {feedback ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-foreground"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
            <span>{feedback.message}</span>
          </div>
          {feedback.txHash ? (
            <button
              type="button"
              onClick={() => void handleCopyTx('feedback', feedback.txHash!)}
              className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 font-mono text-xs text-subtle hover:text-foreground"
            >
              <span>{truncateHex(feedback.txHash, 10, 6)}</span>
              {copiedTxId === 'feedback' ? (
                <Check className="size-3.5 text-success" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
            </button>
          ) : null}
        </div>
      ) : null}

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={filter === 'ACTIONABLE' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setFilter('ACTIONABLE')}
              >
                {isOfficer ? 'Action required' : 'Awaiting decision'}
              </Button>
              <Button
                type="button"
                variant={filter === 'ALL' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setFilter('ALL')}
              >
                All claims ({allReleases.length})
              </Button>

              <Select
                value={filter === 'ACTIONABLE' || filter === 'ALL' ? '' : filter}
                onValueChange={(value) => setFilter(value as QueueFilter)}
              >
                <SelectTrigger className="w-[210px]" aria-label="Filter by specific status">
                  <SelectValue placeholder="Filter by specific status" />
                </SelectTrigger>
                <SelectContent>
                  {FUND_RELEASE_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {st}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void fetchQueue()}
              disabled={loading}
            >
              <RefreshCw
                className={loading ? 'size-3.5 animate-spin' : 'size-3.5'}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>

          <div className="p-4">
            {loadError ? (
              <div className="flex flex-col items-center gap-3 py-10 text-center">
                <AlertCircle className="size-6 text-danger" aria-hidden="true" />
                <p className="text-sm text-danger">{loadError}</p>
                <Button variant="secondary" size="sm" onClick={() => void fetchQueue()}>
                  Retry
                </Button>
              </div>
            ) : loading ? (
              <div className="flex flex-col gap-3" aria-busy="true">
                <Skeleton className="h-28 w-full rounded-lg" />
                <Skeleton className="h-28 w-full rounded-lg" />
              </div>
            ) : visibleReleases.length === 0 ? (
              <EmptyState
                icon={ClipboardCheck}
                title={
                  filter === 'ACTIONABLE'
                    ? isOfficer
                      ? 'No claims awaiting verification'
                      : 'No claims awaiting approval'
                    : 'No matching fund release claims'
                }
                description={
                  filter === 'ACTIONABLE'
                    ? isOfficer
                      ? 'New Contractor fund release requests on your assigned projects will appear here.'
                      : 'Claims verified by Department Officers will appear here for your final approval or rejection.'
                    : 'Switch filters to view all historical approved, rejected, or in-progress claims.'
                }
                action={
                  filter !== 'ALL' && allReleases.length > 0 ? (
                    <Button variant="secondary" size="sm" onClick={() => setFilter('ALL')}>
                      View all claims ({allReleases.length})
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="flex flex-col gap-3.5">
                {visibleReleases.map((rel) => {
                  const currency = rel.project?.currency ?? 'INR';
                  const projectActive = rel.project?.status === 'Active';
                  const canOfficerVerify =
                    isOfficer &&
                    projectActive &&
                    (rel.status === 'Pending' || rel.status === 'Under Review');
                  const canAdminDecide =
                    isGovAdmin && projectActive && rel.status === 'Pending Admin Decision';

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
                            <span className="text-sm font-medium text-foreground">
                              {rel.milestone?.name ?? 'Milestone'}
                            </span>
                            <Badge variant={fundReleaseStatusVariant(rel.status)}>
                              {rel.status}
                            </Badge>
                            {rel.officer_recommendation ? (
                              <Badge
                                variant={officerRecommendationVariant(rel.officer_recommendation)}
                              >
                                Officer: {rel.officer_recommendation}
                              </Badge>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                            <span>Contractor: {rel.contractor?.full_name ?? '—'}</span>
                            <span>·</span>
                            <span className="font-mono">
                              {truncateHex(rel.contractor_wallet, 8, 6)}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">
                              Submitted {formatDate(rel.created_at)}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-0.5 tabular-nums">
                          <span className="text-base font-medium text-foreground">
                            {formatCurrency(rel.requested_amount, currency)}
                          </span>
                          {rel.milestone ? (
                            <span className="text-xs text-muted-foreground">
                              Milestone budget {formatCurrency(rel.milestone.budget_portion, currency)}
                            </span>
                          ) : null}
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

                          {rel.officer_report_document ? (
                            <button
                              type="button"
                              onClick={() => setPreviewDoc(rel.officer_report_document)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-accent/30 bg-accent/5 px-2.5 py-1 text-xs text-foreground hover:bg-accent/10"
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

                        <div className="flex flex-wrap items-center gap-2">
                          <Button variant="ghost" size="sm" asChild>
                            <Link to={`/projects/${rel.project_id}/manage`}>
                              Project
                              <ArrowUpRight className="size-3.5" aria-hidden="true" />
                            </Link>
                          </Button>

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
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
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
          setFeedback({
            message: `Fund release ${actionLabel}.`,
            txHash: updated.tx_hash,
          });
          void fetchQueue();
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
          setFeedback({
            message: `Approved fund release of ${formatCurrency(updated.approved_amount, updated.project?.currency ?? 'INR')} and anchored FundReleaseApproved on-chain.`,
            txHash: updated.tx_hash,
          });
          void fetchQueue();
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
          setFeedback({
            message:
              'Rejected fund release and anchored FundReleaseRejected on-chain (permanently retained in history).',
            txHash: updated.tx_hash,
          });
          void fetchQueue();
        }}
      />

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
