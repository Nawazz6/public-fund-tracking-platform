import { AlertCircle, AlertTriangle, FileSignature, Loader2, Wallet } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { DocumentPreviewModal } from '@/components/shared/DocumentPreviewModal';
import { EvidenceCard } from '@/components/shared/EvidenceCard';
import { EvidenceUploadZone } from '@/components/shared/EvidenceUploadZone';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { useAuth } from '@/hooks/useAuth';
import { truncateHex } from '@/lib/format';
import { readPendingFinding, storePendingFinding } from '@/pages/auditor/pendingFinding';
import { extractApiError } from '@/services/api';
import { investigationService } from '@/services/investigationService';
import type { DocumentRecord } from '@/types/document';
import {
  AUDIT_OUTCOMES,
  type AuditOutcome,
  type CaseRef,
  type SignedFindingPayload,
} from '@/types/investigation';
import { useWallet } from '@/wallet/useWallet';

const NARRATIVE_MAX = 10_000;
const EXTERNAL: AuditOutcome = 'Escalated to External Authorities';
const EXTERNAL_NOTE =
  'This only records your recommendation. The platform does not contact any outside authority.';

interface FindingFormProps {
  caseRef: CaseRef;
  projectId: string;
  /** Reload the case in place, for when something new was added to it. */
  onCaseChanged: () => void;
}

export function FindingForm({ caseRef, projectId, onCaseChanged }: FindingFormProps) {
  const { user } = useAuth();
  const wallet = useWallet();
  const navigate = useNavigate();
  const userId = user?.id ?? '';
  const caseId = 'flag_id' in caseRef ? caseRef.flag_id : caseRef.escalation_id;

  const [outcome, setOutcome] = useState<AuditOutcome | ''>('');
  const [narrative, setNarrative] = useState('');
  const [report, setReport] = useState<DocumentRecord | null>(null);
  const [errors, setErrors] = useState<{ outcome?: string; narrative?: string; report?: string }>(
    {},
  );
  const [formError, setFormError] = useState<{ message: string; reload: boolean } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [pending, setPending] = useState<SignedFindingPayload | null>(() =>
    readPendingFinding(userId, caseId),
  );
  const [canDiscard, setCanDiscard] = useState(false);

  const registeredWallet = user?.wallet_address?.trim() || null;
  const isWrongAccount =
    wallet.address !== null && wallet.address.toLowerCase() !== registeredWallet?.toLowerCase();

  function updatePending(next: SignedFindingPayload | null) {
    storePendingFinding(userId, caseId, next);
    setPending(next);
  }

  function handleReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const next = {
      ...(outcome ? {} : { outcome: 'Choose an outcome.' }),
      ...(narrative.trim() ? {} : { narrative: 'Write your conclusion.' }),
      ...(report ? {} : { report: 'Upload your audit report.' }),
    };
    setErrors(next);
    if (Object.keys(next).length === 0) setConfirmOpen(true);
  }

  async function save(signed: SignedFindingPayload) {
    try {
      const finding = await investigationService.recordFinding(signed);
      storePendingFinding(userId, caseId, null);
      navigate(`/findings/${finding.id}`, { state: { recorded: true } });
    } catch (error) {
      const parsed = extractApiError(error, 'The Server could not save this finding.');
      // The Server rejected it for good, so repeating the same request cannot succeed
      setCanDiscard(
        parsed.status !== undefined &&
          parsed.status >= 400 &&
          parsed.status < 500 &&
          parsed.status !== 401,
      );
      setFormError({ message: parsed.message, reload: false });
    }
  }

  async function handleSign() {
    if (!outcome || !report) return;
    setConfirmOpen(false);
    setFormError(null);
    setBusy(true);
    try {
      const address = wallet.address ?? (await wallet.connect());
      if (!address) throw new Error('Connect your MetaMask wallet to sign this finding.');
      if (address.toLowerCase() !== registeredWallet?.toLowerCase()) {
        throw new Error(
          `MetaMask is using ${truncateHex(address, 8, 6)}, which is not your registered wallet. Switch accounts in MetaMask.`,
        );
      }
      const payload = {
        ...caseRef,
        outcome,
        report_narrative: narrative.trim(),
        report_document_id: report.id,
      };
      const prepared = await investigationService.prepareFinding(payload);
      const { txHash } = await wallet.recordAuditFinding({
        projectId: prepared.project_id,
        findingId: prepared.finding_id,
        flagId: prepared.flag_id,
        findingOutcome: prepared.finding_outcome,
        reportCid: prepared.report_cid,
      });
      const signed = { ...payload, finding_id: prepared.finding_id, tx_hash: txHash };
      updatePending(signed);
      await save(signed);
    } catch (error) {
      const parsed = extractApiError(error, 'Could not sign this finding.');
      setFormError({
        message: parsed.message,
        reload: parsed.errorCode === 'CASE_NOT_UNDER_REVIEW',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRetry() {
    if (!pending) return;
    setFormError(null);
    setBusy(true);
    await save(pending);
    setBusy(false);
  }

  const errorBox = formError ? (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger"
    >
      <span className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {formError.message}
      </span>
      {formError.reload ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            setFormError(null);
            onCaseChanged();
          }}
        >
          Update this case
        </Button>
      ) : null}
    </div>
  ) : null;

  if (pending) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Finish saving your finding</CardTitle>
          <CardDescription>
            Your signature is on the blockchain, but the Server has not saved the finding yet. You
            do not need to sign again.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {errorBox}
          <p className="flex items-center gap-2 text-sm">
            <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
            <span>
              Transaction <span className="font-mono">{truncateHex(pending.tx_hash, 10, 6)}</span>
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void handleRetry()}>
              {busy ? 'Saving…' : 'Save signed finding'}
            </Button>
            {canDiscard ? (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  updatePending(null);
                  setCanDiscard(false);
                  setFormError(null);
                  onCaseChanged();
                }}
              >
                Discard and start again
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Record your finding</CardTitle>
          <CardDescription>
            Your finding closes this case permanently and is signed once with your own wallet.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-5" onSubmit={handleReview} noValidate>
            {errorBox}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="finding-outcome">Outcome</Label>
              <Select
                value={outcome}
                disabled={busy}
                onValueChange={(value) => {
                  setOutcome(value as AuditOutcome);
                  setErrors((current) => ({ ...current, outcome: undefined }));
                }}
              >
                <SelectTrigger id="finding-outcome" aria-invalid={Boolean(errors.outcome)}>
                  <SelectValue placeholder="Choose an outcome" />
                </SelectTrigger>
                <SelectContent>
                  {AUDIT_OUTCOMES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {outcome === EXTERNAL ? (
                <p className="text-xs text-muted-foreground">{EXTERNAL_NOTE}</p>
              ) : null}
              {errors.outcome ? <p className="text-xs text-danger">{errors.outcome}</p> : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="finding-narrative">Conclusion</Label>
              <Textarea
                id="finding-narrative"
                rows={6}
                maxLength={NARRATIVE_MAX}
                value={narrative}
                disabled={busy}
                placeholder="What you checked, what you found and why you chose this outcome"
                aria-invalid={Boolean(errors.narrative)}
                onChange={(e) => {
                  setNarrative(e.target.value);
                  setErrors((current) => ({ ...current, narrative: undefined }));
                }}
              />
              {errors.narrative ? <p className="text-xs text-danger">{errors.narrative}</p> : null}
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Audit report</p>
              {report ? (
                <EvidenceCard
                  document={report}
                  onPreview={setPreviewDoc}
                  onRemove={busy ? undefined : () => setReport(null)}
                />
              ) : (
                <EvidenceUploadZone
                  entityType="AUDIT_REPORT"
                  projectId={projectId}
                  disabled={busy}
                  label="Upload audit report"
                  helperText="PDF, JPEG or PNG, up to 15 MB. Other people on this project can open it."
                  onUploaded={(document) => {
                    setReport(document);
                    setErrors((current) => ({ ...current, report: undefined }));
                  }}
                />
              )}
              {errors.report ? <p className="text-xs text-danger">{errors.report}</p> : null}
            </div>

            <div className="flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Wallet className="size-4 text-muted-foreground" aria-hidden="true" />
                {registeredWallet ? (
                  <span>
                    Signs with{' '}
                    <span className="font-mono text-xs">{truncateHex(registeredWallet, 8, 6)}</span>
                  </span>
                ) : (
                  <span>Ask the Platform Admin to register your wallet.</span>
                )}
                {registeredWallet && isWrongAccount ? (
                  <Badge variant="danger">Switch account in MetaMask</Badge>
                ) : null}
              </div>
              <Button type="submit" disabled={busy || !registeredWallet}>
                {busy ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileSignature className="size-4" aria-hidden="true" />
                )}
                {busy ? 'Recording…' : 'Review and sign'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sign this finding?</DialogTitle>
            <DialogDescription>
              It is recorded permanently on the blockchain and closes the case. You cannot change it
              afterwards.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-4">
            <span className="text-xs text-muted-foreground">Outcome</span>
            <span className="text-sm font-medium">{outcome}</span>
            {outcome === EXTERNAL ? (
              <span className="text-xs text-muted-foreground">{EXTERNAL_NOTE}</span>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
              Go back
            </Button>
            <Button onClick={() => void handleSign()}>Sign with MetaMask</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DocumentPreviewModal
        document={previewDoc}
        open={previewDoc !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewDoc(null);
        }}
      />
    </>
  );
}
