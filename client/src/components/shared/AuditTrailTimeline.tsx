import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Flag,
  Landmark,
  Link2,
  Lock,
  Milestone as MilestoneIcon,
  ReceiptText,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/shared/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { AuditTrailEvent } from '@/types/auditTrail';

type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'ai' | 'outline';

interface EventMeta {
  label: string;
  icon: LucideIcon;
  tone: BadgeTone;
}

const EVENT_METADATA: Record<string, EventMeta> = {
  ProjectCreated: { label: 'Project created', icon: Landmark, tone: 'neutral' },
  BudgetAllocated: { label: 'Budget allocated', icon: Landmark, tone: 'success' },
  MilestoneDefined: { label: 'Milestone defined', icon: MilestoneIcon, tone: 'neutral' },
  FundReleaseRequested: { label: 'Fund release requested', icon: ReceiptText, tone: 'outline' },
  OfficerVerified: { label: 'Officer verified', icon: ClipboardCheck, tone: 'neutral' },
  FundReleaseApproved: { label: 'Fund release approved', icon: CheckCircle2, tone: 'success' },
  FundReleaseRejected: { label: 'Fund release rejected', icon: XCircle, tone: 'danger' },
  AIAnomalyRecorded: { label: 'AI anomaly recorded', icon: ShieldAlert, tone: 'ai' },
  AuditFindingRecorded: { label: 'Audit finding recorded', icon: ShieldCheck, tone: 'warning' },
  ProjectCompleted: { label: 'Project completed', icon: Flag, tone: 'success' },
};

function truncateHex(value: string, head = 10, tail = 6): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatOnChainAmount(value: unknown, currency: string = 'INR'): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  // Smart contract stores exact 2-decimal currency amounts in minor units (x100).
  return formatCurrency(num / 100, currency);
}

function summarizeEvent(event: AuditTrailEvent, currency: string = 'INR'): string {
  const d = event.event_data;
  switch (event.event_type) {
    case 'ProjectCreated':
      return `Project #${String(d.projectId ?? '—')} anchored with budget ${formatOnChainAmount(d.totalBudget, currency)}.`;
    case 'BudgetAllocated':
      return `Allocated ${formatOnChainAmount(d.amount, currency)} to project #${String(d.projectId ?? '—')}.`;
    case 'MilestoneDefined':
      return `Milestone #${String(d.milestoneId ?? '—')} defined with budget portion ${formatOnChainAmount(d.budgetPortion, currency)}.`;
    case 'FundReleaseRequested':
      return `Requested ${formatOnChainAmount(d.requestedAmount, currency)} for milestone #${String(d.milestoneId ?? '—')}.`;
    case 'OfficerVerified':
      return `Verification recorded (${Number(d.recommendationOutcome) === 1 ? 'Recommended' : 'Rejected'}) for milestone #${String(d.milestoneId ?? '—')}.`;
    case 'FundReleaseApproved':
      return `Approved ${formatOnChainAmount(d.approvedAmount, currency)} for milestone #${String(d.milestoneId ?? '—')}.`;
    case 'FundReleaseRejected':
      return `Fund release rejected for milestone #${String(d.milestoneId ?? '—')}.`;
    case 'AIAnomalyRecorded':
      return `Risk score ${String(d.riskScore ?? '—')}/100 flagged (${String(d.anomalyType ?? 'pattern')}).`;
    case 'AuditFindingRecorded': {
      const outcome =
        Number(d.findingOutcome) === 1
          ? 'Escalated to External Authorities'
          : 'Reviewed — No Action Required';
      const source = Number(d.flagId) === 0 ? 'Admin escalation' : `AI Flag #${String(d.flagId)}`;
      return `Finding #${String(d.findingId ?? '—')} (${source}): ${outcome}.`;
    }
    case 'ProjectCompleted':
      return `Project marked completed with final disbursed amount ${formatOnChainAmount(d.finalDisbursedAmount, currency)}.`;
    default:
      return `On-chain event ${event.event_type} anchored in block #${event.block_number}.`;
  }
}

export interface AuditTrailTimelineProps {
  events: AuditTrailEvent[];
  currency?: 'INR' | 'USD';
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  className?: string;
}

export function AuditTrailTimeline({
  events,
  currency = 'INR',
  loading = false,
  error = null,
  onRetry,
  className,
}: AuditTrailTimelineProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedTx, setCopiedTx] = useState<string | null>(null);

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function handleCopyTx(txHash: string) {
    try {
      await navigator.clipboard.writeText(txHash);
      setCopiedTx(txHash);
      window.setTimeout(() => setCopiedTx((prev) => (prev === txHash ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  }

  if (loading) {
    return (
      <div className={cn('flex flex-col gap-3', className)} aria-busy="true">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-lg" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className={cn(
          'flex flex-col items-center gap-3 rounded-lg border border-danger/30 bg-danger/10 px-6 py-8 text-center',
          className,
        )}
      >
        <AlertCircle className="size-5 text-danger" aria-hidden="true" />
        <p className="text-sm text-danger">{error}</p>
        {onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <EmptyState
        icon={Link2}
        title="No blockchain events indexed yet"
        description="Confirmed smart contract events for this project will appear here automatically."
        className={className}
      />
    );
  }

  return (
    <ol className={cn('relative flex flex-col gap-3', className)} aria-label="Blockchain audit trail">
      {events.map((event, index) => {
        const meta = EVENT_METADATA[event.event_type] ?? {
          label: event.event_type,
          icon: Lock,
          tone: 'neutral' as BadgeTone,
        };
        const Icon = meta.icon;
        const isExpanded = Boolean(expandedIds[event.id]);
        const isLast = index === events.length - 1;
        const actor =
          event.event_data.auditorWallet ??
          event.event_data.contractor ??
          event.event_data.officer ??
          event.event_data.authority;
        const cid = event.event_data.reportCid ?? event.event_data.evidenceCids;

        return (
          <li key={event.id} className="relative flex gap-3">
            <div className="flex flex-col items-center">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-card text-foreground shadow-subtle">
                <Icon className="size-4 text-accent" aria-hidden="true" />
              </div>
              {!isLast ? <div className="mt-1 w-px flex-1 bg-border" aria-hidden="true" /> : null}
            </div>

            <div className="flex-1 rounded-lg border bg-card p-4 shadow-subtle">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={meta.tone}>{meta.label}</Badge>
                  <span className="inline-flex items-center gap-1 text-xs text-success">
                    <Lock className="size-3" aria-hidden="true" />
                    Confirmed on blockchain
                  </span>
                </div>
                <time
                  dateTime={event.block_timestamp}
                  className="text-xs text-muted-foreground tabular-nums"
                >
                  {formatTimestamp(event.block_timestamp)}
                </time>
              </div>

              <p className="mt-2 text-sm text-foreground">{summarizeEvent(event, currency)}</p>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs text-muted-foreground">
                <div className="inline-flex items-center gap-1.5 font-mono">
                  <span title={event.tx_hash}>{truncateHex(event.tx_hash)}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyTx(event.tx_hash)}
                    aria-label={`Copy transaction hash for ${meta.label}`}
                    className="inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {copiedTx === event.tx_hash ? (
                      <>
                        <Check className="size-3.5 text-success" aria-hidden="true" />
                        <span className="font-sans text-success">Copied</span>
                      </>
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => toggleExpanded(event.id)}
                  aria-expanded={isExpanded}
                  className="inline-flex items-center gap-1 font-medium text-subtle transition-colors hover:text-foreground"
                >
                  {isExpanded ? (
                    <>
                      <ChevronDown className="size-3.5" aria-hidden="true" />
                      Hide ledger details
                    </>
                  ) : (
                    <>
                      <ChevronRight className="size-3.5" aria-hidden="true" />
                      Ledger details
                    </>
                  )}
                </button>
              </div>

              {isExpanded ? (
                <dl className="mt-3 grid grid-cols-1 gap-2 rounded-md border bg-muted/40 p-3 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Transaction hash</dt>
                    <dd className="mt-0.5 break-all font-mono text-foreground">{event.tx_hash}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Block &amp; log index</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-foreground">
                      Block #{event.block_number} · Log #{event.log_index}
                    </dd>
                  </div>
                  {typeof actor === 'string' && actor ? (
                    <div>
                      <dt className="text-muted-foreground">On-chain actor</dt>
                      <dd className="mt-0.5 break-all font-mono text-foreground">{actor}</dd>
                    </div>
                  ) : null}
                  {typeof cid === 'string' && cid ? (
                    <div>
                      <dt className="text-muted-foreground">IPFS CID reference</dt>
                      <dd className="mt-0.5 break-all font-mono text-foreground">{cid}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
