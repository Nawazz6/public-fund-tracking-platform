import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileText,
  Landmark,
  Loader2,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { DocumentPreviewModal } from '@/components/shared/DocumentPreviewModal';
import { EvidenceCard } from '@/components/shared/EvidenceCard';
import { EvidenceUploadZone } from '@/components/shared/EvidenceUploadZone';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatCurrency, truncateHex } from '@/lib/format';
import {
  fundReleaseStatusVariant,
  officerRecommendationVariant,
} from '@/pages/releases/fundReleaseStatus';
import { extractApiError } from '@/services/api';
import { fundReleaseService } from '@/services/fundReleaseService';
import type { DocumentRecord } from '@/types/document';
import type { FundRelease, OfficerRecommendation } from '@/types/fundRelease';

interface OfficerVerifyModalProps {
  release: FundRelease | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: (updated: FundRelease, actionLabel: string) => void;
}

export function OfficerVerifyModal({
  release,
  open,
  onOpenChange,
  onCompleted,
}: OfficerVerifyModalProps) {
  const [recommendation, setRecommendation] = useState<OfficerRecommendation>('Recommended');
  const [reportDoc, setReportDoc] = useState<DocumentRecord | null>(null);
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [markingReview, setMarkingReview] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);

  useEffect(() => {
    if (open && release) {
      setRecommendation('Recommended');
      setReportDoc(release.officer_report_document ?? null);
      setNotes(release.officer_notes ?? '');
      setFieldErrors({});
      setFormError(null);
      setSubmitting(false);
      setMarkingReview(false);
    }
  }, [open, release]);

  if (!release) return null;

  const currency = release.project?.currency ?? 'INR';

  async function handleStartReview() {
    if (!release) return;
    setFormError(null);
    setMarkingReview(true);
    try {
      const updated = await fundReleaseService.startReview(release.id);
      onCompleted(updated, 'marked Under Review');
    } catch (error) {
      const parsed = extractApiError(error, 'Could not mark request as Under Review.');
      setFormError(parsed.message);
    } finally {
      setMarkingReview(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!release) return;
    setFormError(null);

    const nextErrors: Record<string, string> = {};
    if (!reportDoc) {
      nextErrors.report_document_id =
        'Upload your Officer inspection report (PDF, JPEG, or PNG) before submitting verification.';
    }
    if (recommendation === 'Rejected' && notes.trim().length < 5) {
      nextErrors.notes =
        'Enter inspection notes (at least 5 characters) explaining why rejection is recommended.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const updated = await fundReleaseService.verify(release.id, {
        recommendation,
        report_document_id: reportDoc!.id,
        notes: notes.trim() || null,
      });
      onOpenChange(false);
      onCompleted(
        updated,
        `verified (${recommendation}) and anchored OfficerVerified on-chain`,
      );
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to record Officer verification.');
      setFormError(parsed.message);
      if (Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors(parsed.fieldErrors);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2 pr-6">
              <DialogTitle>Verify fund release claim</DialogTitle>
              <Badge variant={fundReleaseStatusVariant(release.status)}>{release.status}</Badge>
            </div>
            <DialogDescription>
              Review the Contractor&apos;s evidence, attach your site inspection report to IPFS, and
              anchor <code className="font-mono text-xs">OfficerVerified</code> on-chain.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-5">
            {formError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Project &amp; milestone</span>
                <span className="text-sm font-medium text-foreground">
                  {release.milestone?.name ?? 'Milestone'}
                </span>
                <span className="text-xs text-muted-foreground">
                  {release.project?.name ?? 'Project'}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Requested amount</span>
                <span className="text-base font-medium tabular-nums text-foreground">
                  {formatCurrency(release.requested_amount, currency)}
                </span>
                {release.milestone ? (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    of {formatCurrency(release.milestone.remaining_budget, currency)} remaining
                  </span>
                ) : null}
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Contractor</span>
                <span className="text-sm font-medium text-foreground">
                  {release.contractor?.full_name ?? 'Contractor'}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {truncateHex(release.contractor_wallet, 8, 6)}
                </span>
              </div>
            </div>

            {release.status === 'Pending' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-xs">
                <span className="text-subtle">
                  Need time for an on-site check before deciding? Mark this request Under Review.
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={markingReview || submitting}
                  onClick={() => void handleStartReview()}
                >
                  {markingReview ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      Updating…
                    </>
                  ) : (
                    'Mark Under Review'
                  )}
                </Button>
              </div>
            ) : null}

            <div className="flex flex-col gap-2">
              <Label>Contractor supporting evidence ({release.evidence_documents.length})</Label>
              {release.evidence_documents.length === 0 ? (
                <p className="text-xs text-muted-foreground">No evidence files attached.</p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {release.evidence_documents.map((doc) => (
                    <EvidenceCard key={doc.id} document={doc} onPreview={setPreviewDoc} />
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Label>Officer inspection report (required)</Label>
              {reportDoc ? (
                <EvidenceCard
                  document={reportDoc}
                  onPreview={setPreviewDoc}
                  onRemove={submitting ? undefined : () => setReportDoc(null)}
                />
              ) : (
                <EvidenceUploadZone
                  entityType="OFFICER_REPORT"
                  projectId={release.project_id}
                  entityId={release.id}
                  disabled={submitting}
                  label="Upload site inspection report"
                  helperText="Attach your signed verification PDF or site inspection photo (max 15 MB)."
                  onUploaded={(doc) => {
                    setReportDoc(doc);
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.report_document_id;
                      return next;
                    });
                  }}
                />
              )}
              {fieldErrors.report_document_id ? (
                <p className="text-xs text-danger">{fieldErrors.report_document_id}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="verify-recommendation">Verification recommendation</Label>
                <Select
                  value={recommendation}
                  onValueChange={(value) => {
                    setRecommendation(value as OfficerRecommendation);
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.notes;
                      return next;
                    });
                  }}
                  disabled={submitting}
                >
                  <SelectTrigger id="verify-recommendation">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Recommended">Recommend approval</SelectItem>
                    <SelectItem value="Rejected">Recommend rejection</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="verify-notes">
                Inspection notes{recommendation === 'Rejected' ? ' (required)' : ' (optional)'}
              </Label>
              <Textarea
                id="verify-notes"
                rows={3}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  if (fieldErrors.notes) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.notes;
                      return next;
                    });
                  }
                }}
                placeholder={
                  recommendation === 'Rejected'
                    ? 'Explain the discrepancy or missing deliverable observed during site inspection'
                    : 'Summarize site inspection findings for the Government Admin'
                }
                aria-invalid={Boolean(fieldErrors.notes)}
                disabled={submitting}
              />
              {fieldErrors.notes ? (
                <p className="text-xs text-danger">{fieldErrors.notes}</p>
              ) : null}
            </div>

            <DialogFooter className="pt-1">
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Anchoring verification…
                  </>
                ) : (
                  <>
                    <ClipboardCheck className="size-4" aria-hidden="true" />
                    Submit verification
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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

interface AdminApproveModalProps {
  release: FundRelease | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApproved: (updated: FundRelease) => void;
}

export function AdminApproveModal({
  release,
  open,
  onOpenChange,
  onApproved,
}: AdminApproveModalProps) {
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setApproving(false);
    }
  }, [open, release]);

  if (!release) return null;

  const currency = release.project?.currency ?? 'INR';

  async function handleConfirmApprove() {
    if (!release) return;
    setError(null);
    setApproving(true);
    try {
      const updated = await fundReleaseService.approve(release.id);
      onOpenChange(false);
      onApproved(updated);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to approve fund release.');
      setError(parsed.message);
    } finally {
      setApproving(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Approve fund release</DialogTitle>
            <DialogDescription>
              Relays <code className="font-mono text-xs">FundReleaseApproved</code> to the smart
              contract and updates project financial utilization immediately.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            {release.officer_recommendation === 'Rejected' ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <div>
                  <p className="font-medium">Department Officer recommended rejection</p>
                  {release.officer_notes ? (
                    <p className="mt-0.5 text-subtle">{release.officer_notes}</p>
                  ) : null}
                </div>
              </div>
            ) : null}

            <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/30 p-4 text-xs">
              <div>
                <dt className="text-muted-foreground">Disbursement amount</dt>
                <dd className="mt-0.5 text-base font-medium tabular-nums text-foreground">
                  {formatCurrency(release.requested_amount, currency)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Officer recommendation</dt>
                <dd className="mt-1">
                  {release.officer_recommendation ? (
                    <Badge variant={officerRecommendationVariant(release.officer_recommendation)}>
                      {release.officer_recommendation}
                    </Badge>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Project &amp; milestone</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {release.milestone?.name ?? 'Milestone'}
                </dd>
                <dd className="text-muted-foreground">{release.project?.name}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Contractor</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {release.contractor?.full_name ?? 'Contractor'}
                </dd>
                <dd className="font-mono text-muted-foreground">
                  {truncateHex(release.contractor_wallet, 8, 6)}
                </dd>
              </div>
            </dl>

            {release.officer_report_document ? (
              <div className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate font-medium text-foreground">
                    {release.officer_report_document.file_name}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setPreviewDoc(release.officer_report_document)}
                >
                  <Eye className="size-3.5" aria-hidden="true" />
                  Preview report
                </Button>
              </div>
            ) : null}

            <div className="flex items-start gap-2 rounded-lg border bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
              <Landmark className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
              <span>
                Approving is irreversible on-chain and triggers automated AI risk evaluation for the
                project.
              </span>
            </div>
          </div>

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="secondary"
              disabled={approving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="button" disabled={approving} onClick={() => void handleConfirmApprove()}>
              {approving ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Approving on-chain…
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  Confirm approval
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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

interface AdminRejectModalProps {
  release: FundRelease | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRejected: (updated: FundRelease) => void;
}

export function AdminRejectModal({
  release,
  open,
  onOpenChange,
  onRejected,
}: AdminRejectModalProps) {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setReasonError(null);
      setFormError(null);
      setRejecting(false);
    }
  }, [open, release]);

  if (!release) return null;

  const currency = release.project?.currency ?? 'INR';

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!release) return;
    setFormError(null);

    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      setReasonError('Enter a clear rejection reason (at least 5 characters).');
      return;
    }

    setReasonError(null);
    setRejecting(true);
    try {
      const updated = await fundReleaseService.reject(release.id, { reason: trimmed });
      onOpenChange(false);
      onRejected(updated);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to reject fund release.');
      setFormError(parsed.message);
      if (parsed.fieldErrors.reason) {
        setReasonError(parsed.fieldErrors.reason);
      }
    } finally {
      setRejecting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Reject fund release</DialogTitle>
          <DialogDescription>
            Anchors a <code className="font-mono text-xs">keccak256</code> hash of your rejection
            reason in <code className="font-mono text-xs">FundReleaseRejected</code> and retains
            this record permanently in audit history.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs">
            <span className="text-subtle">
              {release.milestone?.name ?? 'Milestone'} ·{' '}
              {release.contractor?.full_name ?? 'Contractor'}
            </span>
            <span className="font-medium tabular-nums text-foreground">
              {formatCurrency(release.requested_amount, currency)}
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reject-release-reason">Rejection reason (required)</Label>
            <Textarea
              id="reject-release-reason"
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (reasonError) setReasonError(null);
              }}
              placeholder="State why this release claim is rejected so the Contractor can address it before resubmitting"
              aria-invalid={Boolean(reasonError)}
              aria-describedby={reasonError ? 'reject-release-reason-error' : undefined}
              disabled={rejecting}
            />
            {reasonError ? (
              <p id="reject-release-reason-error" className="text-xs text-danger">
                {reasonError}
              </p>
            ) : null}
          </div>

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="secondary"
              disabled={rejecting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={rejecting}>
              {rejecting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Rejecting on-chain…
                </>
              ) : (
                <>
                  <XCircle className="size-4" aria-hidden="true" />
                  Reject claim
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
