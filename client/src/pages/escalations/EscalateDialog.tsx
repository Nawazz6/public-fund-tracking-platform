import { AlertCircle, Loader2, Send } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { AIDisclaimer } from '@/components/shared/AIDisclaimer';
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
import { formatDate } from '@/lib/format';
import { isActiveCase } from '@/pages/auditor/aiRisk';
import { aiRiskService } from '@/services/aiRiskService';
import { extractApiError } from '@/services/api';
import { investigationService } from '@/services/investigationService';
import type { AIFlagSummary } from '@/types/aiRisk';

const NO_FLAG = 'none';
const REASON_MAX = 2000;

interface EscalateDialogProps {
  project: { id: string; name: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEscalated: () => void;
}

export function EscalateDialog({ project, open, onOpenChange, onEscalated }: EscalateDialogProps) {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [flags, setFlags] = useState<AIFlagSummary[]>([]);
  const [flagsFailed, setFlagsFailed] = useState(false);
  const [flagId, setFlagId] = useState(NO_FLAG);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setReason('');
    setReasonError(null);
    setFormError(null);
    setFlags([]);
    setFlagsFailed(false);
    setFlagId(NO_FLAG);
    aiRiskService
      .listFlags({ page: 1, project_id: project.id })
      .then((response) => {
        if (current) setFlags(response.items.filter((flag) => isActiveCase(flag.status)));
      })
      .catch(() => {
        if (current) setFlagsFailed(true);
      });
    return () => {
      current = false;
    };
  }, [open, project.id]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!reason.trim()) {
      setReasonError('Enter the reason for this escalation.');
      return;
    }
    setSubmitting(true);
    try {
      await investigationService.createEscalation({
        project_id: project.id,
        reason: reason.trim(),
        ...(flagId === NO_FLAG ? {} : { flag_id: flagId }),
      });
      onOpenChange(false);
      onEscalated();
    } catch (error) {
      setFormError(extractApiError(error, 'Could not send this escalation.').message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (submitting ? undefined : onOpenChange(next))}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Escalate to Auditor</DialogTitle>
          <DialogDescription>
            Send a concern about {project.name} for investigation. It is kept permanently and does
            not pause the project or its payments.
          </DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)} noValidate>
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="escalation-reason">Reason</Label>
            <Textarea
              id="escalation-reason"
              rows={5}
              maxLength={REASON_MAX}
              value={reason}
              disabled={submitting}
              placeholder="Describe what looks wrong and what the Auditor should check"
              aria-invalid={Boolean(reasonError)}
              aria-describedby={reasonError ? 'escalation-reason-error' : undefined}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError(null);
              }}
            />
            {reasonError ? (
              <p id="escalation-reason-error" className="text-xs text-danger">
                {reasonError}
              </p>
            ) : null}
          </div>

          {flags.length > 0 ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="escalation-flag">Related AI flag</Label>
                <Select value={flagId} onValueChange={setFlagId} disabled={submitting}>
                  <SelectTrigger id="escalation-flag">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_FLAG}>Not about an AI flag</SelectItem>
                    {flags.map((flag) => (
                      <SelectItem key={flag.id} value={flag.id}>
                        Risk score {flag.risk_score}, flagged {formatDate(flag.created_at)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  If you link a flag, the Auditor closes both with one finding.
                </p>
              </div>
              <AIDisclaimer />
            </div>
          ) : null}
          {flagsFailed ? (
            <p className="text-xs text-muted-foreground">
              Open AI flags could not be loaded. You can still send this without linking one.
            </p>
          ) : null}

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
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-4" aria-hidden="true" />
              )}
              {submitting ? 'Sending…' : 'Send to Auditor'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
