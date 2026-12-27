import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Gauge,
  Loader2,
  Milestone as MilestoneIcon,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { BudgetAmountInput } from '@/components/shared/BudgetAmountInput';
import { EmptyState } from '@/components/shared/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/useAuth';
import { formatCurrency, formatDate, formatPercent, toNumber } from '@/lib/format';
import { extractApiError } from '@/services/api';
import { milestoneService } from '@/services/milestoneService';
import type {
  Milestone,
  MilestoneListResponse,
  MilestoneStatus,
  ProgressEntry,
} from '@/types/milestone';
import type { Project } from '@/types/project';

const DIGITS_ONLY_REGEX = /^[0-9]+$/;

const createMilestoneSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'Milestone name must be at least 3 characters.')
    .max(255, 'Milestone name must be 255 characters or fewer.'),
  deliverable_description: z
    .string()
    .trim()
    .min(10, 'Describe the deliverable scope (at least 10 characters).')
    .max(4000, 'Description must be 4,000 characters or fewer.'),
  budget_portion: z
    .string()
    .trim()
    .refine((val) => DIGITS_ONLY_REGEX.test(val) && Number(val) > 0, {
      message: 'Enter a positive whole-number budget portion.',
    }),
  due_date: z.string().min(1, 'Select a target due date.'),
});

const recordProgressSchema = z.object({
  progress_percentage: z.number().int().min(0).max(100),
  description: z
    .string()
    .trim()
    .min(5, 'Enter site inspection notes (at least 5 characters).')
    .max(2000, 'Inspection notes must be 2,000 characters or fewer.'),
});

function milestoneStatusVariant(status: MilestoneStatus): 'outline' | 'warning' | 'success' {
  switch (status) {
    case 'Completed':
      return 'success';
    case 'Missed/Overdue':
      return 'warning';
    case 'Active':
    default:
      return 'outline';
  }
}

function formatDateTime(iso: string): string {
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

export interface ProjectMilestonesPanelProps {
  project: Project;
  onProjectChanged: () => void;
  onFeedback: (banner: {
    tone: 'success' | 'danger';
    message: string;
    txHash?: string | null;
  }) => void;
}

export function ProjectMilestonesPanel({
  project,
  onProjectChanged,
  onFeedback,
}: ProjectMilestonesPanelProps) {
  const { user } = useAuth();
  const isAssignedOfficer =
    user?.role === 'DEPARTMENT_OFFICER' && project.assigned_officer_id === user.id;
  const canMutateMilestones = isAssignedOfficer && project.status === 'Active';
  const currency = project.currency;

  const [data, setData] = useState<MilestoneListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Expanded progress history state per milestone
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [progressHistory, setProgressHistory] = useState<Record<string, ProgressEntry[]>>({});
  const [progressLoading, setProgressLoading] = useState<Record<string, boolean>>({});
  const [progressErrors, setProgressErrors] = useState<Record<string, string | null>>({});

  // Define Milestone dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [mName, setMName] = useState('');
  const [mDeliverable, setMDeliverable] = useState('');
  const [mBudget, setMBudget] = useState('');
  const [mDueDate, setMDueDate] = useState('');
  const [createFieldErrors, setCreateFieldErrors] = useState<Record<string, string>>({});
  const [createFormError, setCreateFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Log Physical Progress dialog state
  const [progressTarget, setProgressTarget] = useState<Milestone | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [progressNote, setProgressNote] = useState('');
  const [progressFieldErrors, setProgressFieldErrors] = useState<Record<string, string>>({});
  const [progressFormError, setProgressFormError] = useState<string | null>(null);
  const [savingProgress, setSavingProgress] = useState(false);

  // Complete Milestone dialog state
  const [completeTarget, setCompleteTarget] = useState<Milestone | null>(null);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);

  const milestonesReqVersionRef = useRef(0);
  const progressReqVersionsRef = useRef<Record<string, number>>({});
  const expandedIdsRef = useRef(expandedIds);
  expandedIdsRef.current = expandedIds;
  const activeProjectIdRef = useRef(project.id);
  activeProjectIdRef.current = project.id;

  const invalidateMilestoneHistories = useCallback((milestoneIds: Iterable<string>) => {
    const ids = new Set(milestoneIds);
    if (ids.size === 0) return;

    for (const mid of ids) {
      progressReqVersionsRef.current[mid] = (progressReqVersionsRef.current[mid] ?? 0) + 1;
    }
    setProgressHistory((prev) => {
      const next = { ...prev };
      for (const mid of ids) delete next[mid];
      return next;
    });
    setProgressLoading((prev) => {
      const next = { ...prev };
      for (const mid of ids) delete next[mid];
      return next;
    });
    setProgressErrors((prev) => {
      const next = { ...prev };
      for (const mid of ids) delete next[mid];
      return next;
    });
  }, []);

  const fetchMilestoneProgress = useCallback(async (milestoneId: string) => {
    const version = (progressReqVersionsRef.current[milestoneId] ?? 0) + 1;
    progressReqVersionsRef.current[milestoneId] = version;
    const requestProjectId = activeProjectIdRef.current;
    setProgressLoading((prev) => ({ ...prev, [milestoneId]: true }));
    setProgressErrors((prev) => ({ ...prev, [milestoneId]: null }));
    try {
      const entries = await milestoneService.listProgress(milestoneId);
      if (
        progressReqVersionsRef.current[milestoneId] !== version ||
        activeProjectIdRef.current !== requestProjectId
      ) {
        return;
      }
      setProgressHistory((prev) => ({ ...prev, [milestoneId]: entries }));
    } catch (error) {
      if (
        progressReqVersionsRef.current[milestoneId] !== version ||
        activeProjectIdRef.current !== requestProjectId
      ) {
        return;
      }
      const parsed = extractApiError(error, 'Failed to load physical progress history.');
      setProgressErrors((prev) => ({ ...prev, [milestoneId]: parsed.message }));
    } finally {
      if (
        progressReqVersionsRef.current[milestoneId] === version &&
        activeProjectIdRef.current === requestProjectId
      ) {
        setProgressLoading((prev) => ({ ...prev, [milestoneId]: false }));
      }
    }
  }, []);

  const fetchMilestones = useCallback(
    async (options?: { refreshHistories?: boolean }) => {
      const version = milestonesReqVersionRef.current + 1;
      milestonesReqVersionRef.current = version;
      const requestProjectId = project.id;
      setLoading(true);
      setLoadError(null);
      try {
        const response = await milestoneService.listByProject(requestProjectId);
        if (
          milestonesReqVersionRef.current !== version ||
          activeProjectIdRef.current !== requestProjectId
        ) {
          return;
        }
        setData(response);

        if (options?.refreshHistories) {
          const expandedSnapshot = expandedIdsRef.current;
          const activeIds = new Set(response.items.map((item) => item.id));
          const invalidatedIds = new Set<string>();

          for (const mid of Object.keys(progressReqVersionsRef.current)) {
            if (!activeIds.has(mid) || !expandedSnapshot[mid]) {
              invalidatedIds.add(mid);
            }
          }
          invalidateMilestoneHistories(invalidatedIds);

          for (const item of response.items) {
            if (expandedSnapshot[item.id]) {
              void fetchMilestoneProgress(item.id);
            }
          }
        }
      } catch (error) {
        if (
          milestonesReqVersionRef.current !== version ||
          activeProjectIdRef.current !== requestProjectId
        ) {
          return;
        }
        const parsed = extractApiError(error, 'Failed to load project milestones.');
        setLoadError(parsed.message);
      } finally {
        if (
          milestonesReqVersionRef.current === version &&
          activeProjectIdRef.current === requestProjectId
        ) {
          setLoading(false);
        }
      }
    },
    [project.id, fetchMilestoneProgress, invalidateMilestoneHistories],
  );

  useEffect(() => {
    void fetchMilestones();
    return () => {
      milestonesReqVersionRef.current += 1;
    };
  }, [fetchMilestones]);

  function toggleHistory(milestoneId: string) {
    const nextOpen = !expandedIds[milestoneId];
    setExpandedIds((prev) => ({ ...prev, [milestoneId]: nextOpen }));
    if (nextOpen && !progressHistory[milestoneId] && !progressLoading[milestoneId]) {
      void fetchMilestoneProgress(milestoneId);
    }
  }

  function clearCreateError(field: string) {
    setCreateFormError(null);
    setCreateFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function openCreateDialog() {
    setMName('');
    setMDeliverable('');
    setMBudget('');
    setMDueDate('');
    setCreateFieldErrors({});
    setCreateFormError(null);
    setCreateOpen(true);
  }

  function openProgressDialog(milestone: Milestone) {
    setProgressTarget(milestone);
    setProgressPct(milestone.physical_progress_pct);
    setProgressNote('');
    setProgressFieldErrors({});
    setProgressFormError(null);
  }

  async function handleCreateMilestone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateFormError(null);

    const parsed = createMilestoneSchema.safeParse({
      name: mName,
      deliverable_description: mDeliverable,
      budget_portion: mBudget,
      due_date: mDueDate,
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setCreateFieldErrors(next);
      return;
    }

    const remaining = toNumber(data?.remaining_milestone_budget ?? project.allocated_budget);
    if (Number(parsed.data.budget_portion) > remaining) {
      setCreateFieldErrors({
        budget_portion: `Exceeds remaining allocated budget (${formatCurrency(remaining, currency)}).`,
      });
      return;
    }

    if (parsed.data.due_date < project.start_date) {
      setCreateFieldErrors({
        due_date: 'Due date must be on or after the project start date.',
      });
      return;
    }

    setCreateFieldErrors({});
    setCreating(true);
    const requestProjectId = project.id;
    try {
      const created = await milestoneService.create(requestProjectId, {
        name: parsed.data.name,
        deliverable_description: parsed.data.deliverable_description,
        budget_portion: Number(parsed.data.budget_portion).toFixed(2),
        due_date: parsed.data.due_date,
      });
      if (activeProjectIdRef.current !== requestProjectId) return;
      setCreateOpen(false);
      onFeedback({
        tone: 'success',
        message: `Defined milestone "${created.name}" and anchored MilestoneDefined on-chain.`,
        txHash: created.latest_tx_hash,
      });
      await fetchMilestones();
      if (activeProjectIdRef.current !== requestProjectId) return;
      onProjectChanged();
    } catch (error) {
      if (activeProjectIdRef.current !== requestProjectId) return;
      const apiErr = extractApiError(error, 'Could not define milestone.');
      setCreateFormError(apiErr.message);
      if (Object.keys(apiErr.fieldErrors).length > 0) {
        setCreateFieldErrors(apiErr.fieldErrors);
      }
    } finally {
      if (activeProjectIdRef.current === requestProjectId) {
        setCreating(false);
      }
    }
  }

  async function handleSaveProgress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!progressTarget) return;
    setProgressFormError(null);

    const parsed = recordProgressSchema.safeParse({
      progress_percentage: progressPct,
      description: progressNote,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setProgressFieldErrors(next);
      return;
    }

    if (parsed.data.progress_percentage < progressTarget.physical_progress_pct) {
      setProgressFieldErrors({
        progress_percentage: `Physical progress cannot decrease below ${progressTarget.physical_progress_pct}%.`,
      });
      return;
    }

    setProgressFieldErrors({});
    setSavingProgress(true);
    const requestProjectId = project.id;
    const targetId = progressTarget.id;
    const targetName = progressTarget.name;
    try {
      await milestoneService.recordProgress(targetId, parsed.data);
      if (activeProjectIdRef.current !== requestProjectId) return;
      setProgressTarget(null);
      onFeedback({
        tone: 'success',
        message: `Logged ${parsed.data.progress_percentage}% physical progress for "${targetName}".`,
      });
      await fetchMilestones();
      if (activeProjectIdRef.current !== requestProjectId) return;
      if (expandedIdsRef.current[targetId]) {
        await fetchMilestoneProgress(targetId);
      } else {
        invalidateMilestoneHistories([targetId]);
      }
      if (activeProjectIdRef.current !== requestProjectId) return;
      onProjectChanged();
    } catch (error) {
      if (activeProjectIdRef.current !== requestProjectId) return;
      const apiErr = extractApiError(error, 'Could not record physical progress.');
      setProgressFormError(apiErr.message);
    } finally {
      if (activeProjectIdRef.current === requestProjectId) {
        setSavingProgress(false);
      }
    }
  }

  async function handleConfirmComplete() {
    if (!completeTarget) return;
    setCompleteError(null);
    setCompleting(true);
    const requestProjectId = project.id;
    try {
      const updated = await milestoneService.complete(completeTarget.id);
      if (activeProjectIdRef.current !== requestProjectId) return;
      setCompleteTarget(null);
      onFeedback({
        tone: 'success',
        message: `Marked milestone "${updated.name}" as Completed.`,
      });
      await fetchMilestones();
      if (activeProjectIdRef.current !== requestProjectId) return;
      onProjectChanged();
    } catch (error) {
      if (activeProjectIdRef.current !== requestProjectId) return;
      const apiErr = extractApiError(error, 'Could not complete milestone.');
      setCompleteError(apiErr.message);
    } finally {
      if (activeProjectIdRef.current === requestProjectId) {
        setCompleting(false);
      }
    }
  }

  const milestones = data?.items ?? [];
  const totalMilestoneBudget = toNumber(data?.total_milestone_budget ?? 0);
  const allocatedBudget = toNumber(data?.allocated_budget ?? project.allocated_budget);
  const remainingMilestoneBudget = Math.max(
    0,
    toNumber(data?.remaining_milestone_budget ?? allocatedBudget - totalMilestoneBudget),
  );
  const projectPhysicalPct = data?.project_physical_progress_pct ?? project.physical_progress_pct;
  const completedCount = milestones.filter((m) => m.status === 'Completed').length;
  const overdueCount = milestones.filter((m) => m.status === 'Missed/Overdue').length;

  return (
    <div className="flex flex-col gap-6">
      {/* Summary KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Milestone budget reserved</span>
            <span className="text-xl font-medium tabular-nums">
              {loading ? '—' : formatCurrency(totalMilestoneBudget, currency)}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {loading
                ? 'Loading…'
                : `${formatCurrency(remainingMilestoneBudget, currency)} remaining of ${formatCurrency(allocatedBudget, currency)}`}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Physical progress (site)</span>
            <span className="text-xl font-medium tabular-nums text-success">
              {loading ? '—' : formatPercent(projectPhysicalPct)}
            </span>
            <span className="text-xs text-muted-foreground">
              Tracked separately from financial spending
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Completed milestones</span>
            <span className="text-xl font-medium tabular-nums">
              {loading ? '—' : `${completedCount} / ${milestones.length}`}
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Missed / overdue</span>
            <span
              className={
                overdueCount > 0
                  ? 'text-xl font-medium tabular-nums text-warning'
                  : 'text-xl font-medium tabular-nums text-muted-foreground'
              }
            >
              {loading ? '—' : overdueCount}
            </span>
          </CardContent>
        </Card>
      </div>

      {/* Action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted-foreground">
          {canMutateMilestones
            ? 'Define project milestones within the allocated budget and log verified physical progress.'
            : project.status === 'Draft'
              ? 'Activate this project (assign officer and allocate budget) before milestones can be defined.'
              : project.status === 'Completed'
                ? 'Project is Completed. Milestones and physical progress records are read-only.'
                : 'Milestones and physical progress are owned by the assigned Department Officer.'}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void fetchMilestones({ refreshHistories: true })}
            disabled={loading}
          >
            <RefreshCw
              className={loading ? 'size-3.5 animate-spin' : 'size-3.5'}
              aria-hidden="true"
            />
            Refresh
          </Button>
          {canMutateMilestones ? (
            <Button
              size="sm"
              onClick={openCreateDialog}
              disabled={remainingMilestoneBudget <= 0}
              title={
                remainingMilestoneBudget <= 0
                  ? 'All allocated project budget is already reserved across milestones.'
                  : undefined
              }
            >
              <Plus aria-hidden="true" />
              Define milestone
            </Button>
          ) : null}
        </div>
      </div>

      {/* Content states */}
      {loadError ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <AlertCircle className="size-5 text-danger" aria-hidden="true" />
            <p className="text-sm text-danger">{loadError}</p>
            <Button variant="secondary" size="sm" onClick={() => void fetchMilestones()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : loading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          {Array.from({ length: 2 }).map((_, idx) => (
            <Skeleton key={idx} className="h-32 w-full rounded-lg" />
          ))}
        </div>
      ) : milestones.length === 0 ? (
        <Card>
          <EmptyState
            icon={MilestoneIcon}
            title="No milestones defined yet"
            description={
              canMutateMilestones
                ? 'Define the first milestone to anchor its budget portion and target due date on-chain.'
                : project.status === 'Draft'
                  ? 'Once this project is Active, the assigned Department Officer can define milestones here.'
                  : 'The assigned Department Officer has not defined any milestones for this project yet.'
            }
            action={
              canMutateMilestones && remainingMilestoneBudget > 0 ? (
                <Button size="sm" onClick={openCreateDialog}>
                  <Plus aria-hidden="true" />
                  Define milestone
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {milestones.map((milestone) => {
            const isExpanded = Boolean(expandedIds[milestone.id]);
            const entries = progressHistory[milestone.id] ?? [];
            const histLoading = Boolean(progressLoading[milestone.id]);
            const histError = progressErrors[milestone.id];

            return (
              <Card key={milestone.id}>
                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-medium text-foreground">{milestone.name}</h3>
                        <Badge variant={milestoneStatusVariant(milestone.status)}>
                          {milestone.status}
                        </Badge>
                        {milestone.on_chain_id !== null ? (
                          <span className="font-mono text-xs text-muted-foreground">
                            #{milestone.on_chain_id}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-sm text-subtle">{milestone.deliverable_description}</p>
                    </div>

                    {canMutateMilestones && milestone.status !== 'Completed' ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openProgressDialog(milestone)}
                        >
                          <Gauge className="size-3.5" aria-hidden="true" />
                          Log progress
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setCompleteError(null);
                            setCompleteTarget(milestone);
                          }}
                        >
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          Complete
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {/* Metrics row: Budget vs Physical progress (strictly separate) */}
                  <div className="grid grid-cols-1 gap-4 rounded-lg border bg-muted/30 p-3.5 sm:grid-cols-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-muted-foreground">Budget portion</span>
                      <span className="text-sm font-medium tabular-nums text-foreground">
                        {formatCurrency(milestone.budget_portion, currency)}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        Disbursed: {formatCurrency(milestone.disbursed_amount, currency)}
                      </span>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-muted-foreground">Target due date</span>
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium tabular-nums text-foreground">
                        <Calendar className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        {formatDate(milestone.due_date)}
                      </span>
                      {milestone.completed_at ? (
                        <span className="text-xs text-success tabular-nums">
                          Completed {formatDate(milestone.completed_at)}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="text-muted-foreground">Physical progress</span>
                        <span className="font-medium text-foreground">
                          {milestone.physical_progress_pct}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-success transition-[width]"
                          style={{ width: `${milestone.physical_progress_pct}%` }}
                        />
                      </div>
                      {milestone.latest_progress_note ? (
                        <p className="truncate text-xs text-muted-foreground">
                          {milestone.latest_progress_note}
                        </p>
                      ) : (
                        <span className="text-xs text-muted-foreground">No inspection logged yet</span>
                      )}
                    </div>
                  </div>

                  {/* Expandable physical progress history */}
                  <div className="border-t pt-2.5">
                    <button
                      type="button"
                      onClick={() => toggleHistory(milestone.id)}
                      aria-expanded={isExpanded}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-subtle transition-colors hover:text-foreground"
                    >
                      {isExpanded ? (
                        <ChevronDown className="size-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      )}
                      Physical progress log ({milestone.progress_entry_count})
                    </button>

                    {isExpanded ? (
                      <div className="mt-3">
                        {histLoading ? (
                          <div className="flex flex-col gap-2" aria-busy="true">
                            <Skeleton className="h-12 w-full rounded-md" />
                          </div>
                        ) : histError ? (
                          <p className="text-xs text-danger">{histError}</p>
                        ) : entries.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            No physical progress updates have been recorded for this milestone yet.
                          </p>
                        ) : (
                          <ol className="flex flex-col gap-2.5 border-l pl-4">
                            {entries.map((entry) => (
                              <li
                                key={entry.id}
                                className="rounded-md border bg-muted/20 px-3.5 py-2.5 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <Badge variant="success" className="tabular-nums">
                                      {entry.progress_percentage}%
                                    </Badge>
                                    <span className="font-medium text-foreground">
                                      {entry.recorder?.full_name ?? 'Department Officer'}
                                    </span>
                                  </div>
                                  <span className="inline-flex items-center gap-1 text-muted-foreground tabular-nums">
                                    <Clock className="size-3" aria-hidden="true" />
                                    {formatDateTime(entry.created_at)}
                                  </span>
                                </div>
                                {entry.description ? (
                                  <p className="mt-1.5 text-subtle">{entry.description}</p>
                                ) : null}
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Define Milestone Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Define project milestone</DialogTitle>
            <DialogDescription>
              Reserves a portion of the project&apos;s allocated budget and anchors{' '}
              <code className="font-mono text-foreground">MilestoneDefined</code> on-chain.
            </DialogDescription>
          </DialogHeader>

          <form className="flex flex-col gap-4" onSubmit={handleCreateMilestone} noValidate>
            {createFormError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{createFormError}</span>
              </div>
            ) : null}

            <dl className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/40 p-3 text-xs tabular-nums">
              <div>
                <dt className="text-muted-foreground">Allocated</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {formatCurrency(allocatedBudget, currency)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Reserved</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {formatCurrency(totalMilestoneBudget, currency)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Remaining</dt>
                <dd className="mt-0.5 font-medium text-accent">
                  {formatCurrency(remainingMilestoneBudget, currency)}
                </dd>
              </div>
            </dl>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="milestone-name">Milestone name</Label>
              <Input
                id="milestone-name"
                value={mName}
                onChange={(e) => {
                  setMName(e.target.value);
                  clearCreateError('name');
                }}
                placeholder="e.g. Subgrade & Stormwater Drainage"
                aria-invalid={Boolean(createFieldErrors.name)}
                disabled={creating}
              />
              {createFieldErrors.name ? (
                <p className="text-xs text-danger">{createFieldErrors.name}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="milestone-budget">Budget portion ({currency})</Label>
              <BudgetAmountInput
                id="milestone-budget"
                value={mBudget}
                onChange={(digits) => {
                  setMBudget(digits);
                  clearCreateError('budget_portion');
                }}
                currency={currency}
                step={1000}
                max={remainingMilestoneBudget}
                placeholder="e.g. 200000"
                disabled={creating}
                invalid={Boolean(createFieldErrors.budget_portion)}
              />
              {mBudget && Number(mBudget) > 0 ? (
                <p className="text-xs font-medium text-foreground tabular-nums">
                  {formatCurrency(mBudget, currency)}
                </p>
              ) : null}
              {createFieldErrors.budget_portion ? (
                <p className="text-xs text-danger">{createFieldErrors.budget_portion}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="milestone-due-date">Target due date</Label>
              <DatePicker
                id="milestone-due-date"
                value={mDueDate}
                onChange={(iso) => {
                  setMDueDate(iso);
                  clearCreateError('due_date');
                }}
                minDate={project.start_date}
                placeholder="Select target due date"
                invalid={Boolean(createFieldErrors.due_date)}
                disabled={creating}
              />
              {createFieldErrors.due_date ? (
                <p className="text-xs text-danger">{createFieldErrors.due_date}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="milestone-deliverable">Deliverable description</Label>
              <Textarea
                id="milestone-deliverable"
                rows={3}
                value={mDeliverable}
                onChange={(e) => {
                  setMDeliverable(e.target.value);
                  clearCreateError('deliverable_description');
                }}
                placeholder="Describe verifiable physical outputs required to complete this milestone."
                aria-invalid={Boolean(createFieldErrors.deliverable_description)}
                disabled={creating}
              />
              {createFieldErrors.deliverable_description ? (
                <p className="text-xs text-danger">{createFieldErrors.deliverable_description}</p>
              ) : null}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Anchoring…
                  </>
                ) : (
                  'Define milestone'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Log Physical Progress Dialog */}
      <Dialog
        open={progressTarget !== null}
        onOpenChange={(open) => {
          if (!open) setProgressTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log physical progress</DialogTitle>
            <DialogDescription>
              {progressTarget
                ? `${progressTarget.name} — current verified progress is ${progressTarget.physical_progress_pct}%. Progress is monotonic and cannot decrease.`
                : ''}
            </DialogDescription>
          </DialogHeader>

          <form className="flex flex-col gap-4" onSubmit={handleSaveProgress} noValidate>
            {progressFormError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{progressFormError}</span>
              </div>
            ) : null}

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="progress-slider">Verified physical completion</Label>
                <span className="text-lg font-medium tabular-nums text-success">
                  {progressPct}%
                </span>
              </div>
              <input
                id="progress-slider"
                type="range"
                min={progressTarget?.physical_progress_pct ?? 0}
                max={100}
                step={1}
                value={progressPct}
                onChange={(e) => {
                  setProgressPct(Number(e.target.value));
                  setProgressFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.progress_percentage;
                    return next;
                  });
                }}
                disabled={savingProgress}
                className="h-2 w-full cursor-pointer accent-[rgb(var(--success))]"
              />
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {[10, 25, 50, 75, 100]
                  .filter((val) => val >= (progressTarget?.physical_progress_pct ?? 0))
                  .map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      variant={progressPct === preset ? 'primary' : 'secondary'}
                      size="sm"
                      className="h-7 px-2.5 text-xs tabular-nums"
                      onClick={() => setProgressPct(preset)}
                      disabled={savingProgress}
                    >
                      {preset}%
                    </Button>
                  ))}
              </div>
              {progressFieldErrors.progress_percentage ? (
                <p className="text-xs text-danger">{progressFieldErrors.progress_percentage}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="progress-note">Site inspection notes</Label>
              <Textarea
                id="progress-note"
                rows={3}
                value={progressNote}
                onChange={(e) => {
                  setProgressNote(e.target.value);
                  setProgressFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.description;
                    return next;
                  });
                }}
                placeholder="Summarize measured site work, quality checks, or engineer remarks."
                aria-invalid={Boolean(progressFieldErrors.description)}
                disabled={savingProgress}
              />
              {progressFieldErrors.description ? (
                <p className="text-xs text-danger">{progressFieldErrors.description}</p>
              ) : null}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setProgressTarget(null)}
                disabled={savingProgress}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingProgress}>
                {savingProgress ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  'Save progress update'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Complete Milestone Confirmation Dialog */}
      <Dialog
        open={completeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCompleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark milestone as Completed?</DialogTitle>
            <DialogDescription>
              {completeTarget
                ? `"${completeTarget.name}" (currently ${completeTarget.physical_progress_pct}% physical progress) will transition to Completed in PostgreSQL.`
                : ''}
            </DialogDescription>
          </DialogHeader>

          {completeError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{completeError}</span>
            </div>
          ) : null}

          <p className="text-xs text-subtle">
            This is an operational status transition recorded by the assigned Department Officer. No
            new progress entries can be added after completion.
          </p>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCompleteTarget(null)}
              disabled={completing}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleConfirmComplete()}
              disabled={completing}
            >
              {completing ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Completing…
                </>
              ) : (
                'Confirm completion'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
