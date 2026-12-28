import { AlertCircle, ExternalLink, Loader2 } from 'lucide-react';
import { useState } from 'react';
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
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/lib/format';
import { extractApiError } from '@/services/api';
import { showToast } from '@/lib/toast';
import { investigationService } from '@/services/investigationService';
import type { FindingDetail } from '@/types/investigation';

const SUMMARY_MAX = 1000;

interface PublicSummaryCardProps {
  finding: FindingDetail;
  onChanged: (finding: FindingDetail) => void;
}

/** Where the Government Admin decides what citizens can read about a finding. */
export function PublicSummaryCard({ finding, onChanged }: PublicSummaryCardProps) {
  const [editing, setEditing] = useState(!finding.is_published);
  const [text, setText] = useState(finding.public_summary ?? '');
  const [textError, setTextError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'publish' | 'withdraw' | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const summary = text.trim();
  const isWithdrawing = confirming === 'withdraw';

  function review() {
    if (!summary) {
      setTextError('Write a public summary first.');
      return;
    }
    setSaveError(null);
    setConfirming('publish');
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      const updated = isWithdrawing
        ? await investigationService.withdrawSummary(finding.id)
        : await investigationService.publishSummary(finding.id, summary);
      setText(updated.public_summary ?? '');
      setEditing(!updated.is_published);
      setConfirming(null);
      onChanged(updated);
      showToast(
        isWithdrawing
          ? 'Summary withdrawn. Citizens can no longer see it.'
          : 'Summary published. Citizens can read it now.',
      );
    } catch (error) {
      setSaveError(extractApiError(error, 'The public summary could not be saved.').message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Public summary</CardTitle>
          <Badge variant={finding.is_published ? 'success' : 'neutral'}>
            {finding.is_published ? 'Published' : 'Not published'}
          </Badge>
        </div>
        <CardDescription>
          The public site shows the outcome, the audit date and this summary. It does not show the
          Auditor&apos;s conclusion or report.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {editing ? (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="public-summary">Summary for citizens</Label>
              <Textarea
                id="public-summary"
                rows={5}
                maxLength={SUMMARY_MAX}
                value={text}
                aria-invalid={Boolean(textError)}
                aria-describedby={
                  textError ? 'public-summary-error public-summary-hint' : 'public-summary-hint'
                }
                onChange={(event) => {
                  setText(event.target.value);
                  setTextError(null);
                }}
              />
              {textError ? (
                <p id="public-summary-error" className="text-xs text-danger">
                  {textError}
                </p>
              ) : null}
              <div
                id="public-summary-hint"
                className="flex flex-wrap justify-between gap-x-4 text-xs text-muted-foreground"
              >
                <span>Leave out names, contact details, wallet addresses and AI scores.</span>
                <span className="tabular-nums">
                  {text.length} of {SUMMARY_MAX}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={review}>
                {finding.is_published ? 'Publish changes' : 'Publish'}
              </Button>
              {finding.is_published ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setText(finding.public_summary ?? '');
                    setTextError(null);
                    setEditing(false);
                  }}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <p className="max-w-prose whitespace-pre-wrap break-words text-sm">
              {finding.public_summary}
            </p>
            {finding.published_at ? (
              <p className="text-xs text-muted-foreground">
                Published {formatDateTime(finding.published_at)}
                {finding.publisher ? ` by ${finding.publisher.full_name}` : ''}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" asChild>
                {/* A new tab, because public pages end the session of the tab they open in */}
                <a
                  href={`/projects/${finding.project.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View public page
                  <ExternalLink aria-hidden="true" />
                </a>
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSaveError(null);
                  setConfirming('withdraw');
                }}
              >
                Withdraw
              </Button>
            </div>
          </>
        )}
      </CardContent>

      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setConfirming(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {isWithdrawing ? 'Withdraw from the public site?' : 'Publish to the public site?'}
            </DialogTitle>
            <DialogDescription>
              {isWithdrawing
                ? 'Citizens will no longer see this audit result. The text is kept so you can publish it again.'
                : 'Anyone will be able to read this without signing in.'}
            </DialogDescription>
          </DialogHeader>
          {isWithdrawing ? null : (
            <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/40 p-4 text-sm">
              <p className="font-medium">{finding.outcome}</p>
              <p className="whitespace-pre-wrap break-words text-subtle">{summary}</p>
            </div>
          )}
          {saveError ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {saveError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" disabled={saving} onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void save()}>
              {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {isWithdrawing ? 'Withdraw summary' : 'Publish summary'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
