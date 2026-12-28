import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Flag,
  Landmark,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { BudgetBar } from '@/components/charts/BudgetBar';
import { AuditTrailTimeline } from '@/components/shared/AuditTrailTimeline';
import { BudgetAmountInput } from '@/components/shared/BudgetAmountInput';
import { IndiaLocationFields } from '@/components/shared/IndiaLocationFields';
import { MoneyBar, WorkBar } from '@/components/shared/ProgressBars';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/useAuth';
import {
  formatCurrency,
  formatDate,
  formatPercent,
  formatProjectLocation,
  toNumber,
  truncateHex,
} from '@/lib/format';
import { showToast } from '@/lib/toast';
import { EscalateDialog } from '@/pages/escalations/EscalateDialog';
import { ProjectDocumentsPanel } from '@/pages/projects/ProjectDocumentsPanel';
import { ProjectFindings } from '@/pages/projects/ProjectFindings';
import { ProjectFundReleasesPanel } from '@/pages/projects/ProjectFundReleasesPanel';
import { ProjectMilestonesPanel } from '@/pages/projects/ProjectMilestonesPanel';
import { ProjectProgressHistory } from '@/pages/projects/ProjectProgressHistory';
import { ProjectRiskSummary } from '@/pages/projects/ProjectRiskSummary';
import { projectStatusVariant } from '@/pages/projects/projectStatus';
import { extractApiError } from '@/services/api';
import { auditTrailService } from '@/services/auditTrailService';
import { projectService } from '@/services/projectService';
import type { AuditTrailEvent } from '@/types/auditTrail';
import { APPROVED_PROJECT_CATEGORIES, type OfficerOption, type Project } from '@/types/project';

interface FeedbackBanner {
  tone: 'success' | 'danger';
  message: string;
  txHash?: string | null;
}

interface NavigationState {
  banner?: string;
  txHash?: string | null;
}

const DIGITS_ONLY_REGEX = /^[0-9]+$/;

const editProjectSchema = z.object({
  name: z.string().trim().min(3, 'Project name must be at least 3 characters.').max(255),
  description: z.string().trim().min(10, 'Description must be at least 10 characters.').max(4000),
  category: z.string().trim().min(2, 'Select a category.'),
  state: z.string().trim().min(2, 'Select a state or union territory.').max(100),
  city: z.string().trim().min(2, 'Select or enter a city.').max(100),
  region_district: z.string().trim().min(2, 'Select or enter a district.').max(100),
  site_address: z
    .string()
    .trim()
    .min(5, 'Enter the street or site address (at least 5 characters).')
    .max(500),
  expected_end_date: z.string().min(1, 'Select an expected end date.'),
});

const PROJECT_TABS = ['overview', 'milestones', 'finances', 'evidence', 'audit-trail'];

export function ProjectManagePage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { user } = useAuth();
  const isGovAdmin = user?.role === 'GOVERNMENT_ADMIN';

  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The tab lives in the URL (?tab=milestones) so notifications can link straight to it.
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab = tabParam && PROJECT_TABS.includes(tabParam) ? tabParam : 'overview';
  const setActiveTab = (tab: string) => setSearchParams({ tab }, { replace: true });

  const initialNavState = (location.state as NavigationState | null) ?? null;
  const [feedback, setBanner] = useState<FeedbackBanner | null>(
    initialNavState?.banner
      ? {
          tone: 'success',
          message: initialNavState.banner,
          txHash: initialNavState.txHash ?? null,
        }
      : null,
  );
  // A plain success is a pop-up. Errors and transaction hashes stay on the page.
  const setFeedback = useCallback((next: FeedbackBanner | null) => {
    if (next?.tone === 'success' && !next.txHash) {
      showToast(next.message);
      setBanner(null);
    } else {
      setBanner(next);
    }
  }, []);
  const [copiedTx, setCopiedTx] = useState(false);

  // Audit trail state
  const [auditEvents, setAuditEvents] = useState<AuditTrailEvent[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditLoaded, setAuditLoaded] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Allocate budget dialog state
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [budgetAmount, setBudgetAmount] = useState('');
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [allocating, setAllocating] = useState(false);

  // Assign officer dialog state (officers pre-fetched on mount so dialog opens smoothly)
  const [officerOpen, setOfficerOpen] = useState(false);
  const [officers, setOfficers] = useState<OfficerOption[]>([]);
  const [officersLoaded, setOfficersLoaded] = useState(false);
  const [officersLoading, setOfficersLoading] = useState(false);
  const [officersFetchError, setOfficersFetchError] = useState<string | null>(null);
  const [selectedOfficerId, setSelectedOfficerId] = useState('');
  const [officerError, setOfficerError] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);

  // Edit project dialog state
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editStateName, setEditStateName] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editRegion, setEditRegion] = useState('');
  const [editSiteAddress, setEditSiteAddress] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editFieldErrors, setEditFieldErrors] = useState<Record<string, string>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Complete project dialog state
  const [completeOpen, setCompleteOpen] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);

  const [escalateOpen, setEscalateOpen] = useState(false);

  const fetchProject = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await projectService.get(id);
      setProject(data);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to load project details.');
      setLoadError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadOfficers = useCallback(async () => {
    if (!isGovAdmin) return;
    setOfficersLoading(true);
    setOfficersFetchError(null);
    try {
      const list = await projectService.listOfficers();
      setOfficers(list);
      setOfficersLoaded(true);
      setSelectedOfficerId((prev) => {
        if (prev && list.some((o) => o.id === prev)) return prev;
        if (!project?.assigned_officer_id && list.length === 1) return list[0].id;
        return '';
      });
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to load active Department Officers.');
      setOfficersFetchError(parsed.message);
    } finally {
      setOfficersLoading(false);
    }
  }, [isGovAdmin, project?.assigned_officer_id]);

  const fetchAuditTrail = useCallback(async () => {
    if (!id) return;
    setAuditLoading(true);
    setAuditError(null);
    try {
      const data = await auditTrailService.getProjectAuditTrail(id, {
        page: 1,
        page_size: 50,
        order: 'desc',
      });
      setAuditEvents(data.items);
      setAuditTotal(data.total);
      setAuditLoaded(true);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to load blockchain audit trail.');
      setAuditError(parsed.message);
    } finally {
      setAuditLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void fetchProject();
  }, [fetchProject]);

  useEffect(() => {
    if (
      isGovAdmin &&
      project &&
      project.status !== 'Completed' &&
      !officersLoaded &&
      !officersLoading &&
      !officersFetchError
    ) {
      void loadOfficers();
    }
  }, [isGovAdmin, project, officersLoaded, officersLoading, officersFetchError, loadOfficers]);

  useEffect(() => {
    if (activeTab === 'audit-trail' && !auditLoaded && !auditLoading) {
      void fetchAuditTrail();
    }
  }, [activeTab, auditLoaded, auditLoading, fetchAuditTrail]);

  function clearEditFieldError(field: string) {
    setEditError(null);
    setEditFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleCopyTx(txHash: string) {
    try {
      await navigator.clipboard.writeText(txHash);
      setCopiedTx(true);
      window.setTimeout(() => setCopiedTx(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted contexts.
    }
  }

  function openBudgetDialog() {
    if (!project) return;
    const remaining = Math.max(
      0,
      Math.floor(toNumber(project.total_budget) - toNumber(project.allocated_budget)),
    );
    setBudgetAmount(remaining > 0 ? String(remaining) : '');
    setBudgetError(null);
    setBudgetOpen(true);
  }

  function openOfficerDialog() {
    if (!project) return;
    const defaultId = project.assigned_officer_id ?? (officers.length === 1 ? officers[0].id : '');
    setSelectedOfficerId(defaultId);
    setOfficerError(null);
    setOfficerOpen(true);

    // Revalidate when never fetched yet or when a previous successful fetch was empty.
    // Preserve an existing prefetch error so the dialog shows it with an explicit Retry action,
    // and open populated lists immediately with zero layout shift.
    if (
      ((!officersLoaded && !officersFetchError) || (officersLoaded && officers.length === 0)) &&
      !officersLoading
    ) {
      void loadOfficers();
    }
  }

  function openEditDialog() {
    if (!project) return;
    setEditName(project.name);
    setEditDescription(project.description);
    setEditCategory(project.category);
    setEditStateName(project.state);
    setEditCity(project.city);
    setEditRegion(project.region_district);
    setEditSiteAddress(project.site_address);
    setEditEndDate(project.expected_end_date);
    setEditFieldErrors({});
    setEditError(null);
    setEditOpen(true);
  }

  async function handleAllocateBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    setBudgetError(null);

    const trimmed = budgetAmount.trim();
    if (!DIGITS_ONLY_REGEX.test(trimmed) || Number(trimmed) <= 0) {
      setBudgetError('Enter a positive whole-number amount using digits 0–9 only.');
      return;
    }

    const remaining = Number(
      (toNumber(project.total_budget) - toNumber(project.allocated_budget)).toFixed(2),
    );
    if (Number(trimmed) > remaining) {
      setBudgetError(
        `Amount exceeds remaining unallocated budget (${formatCurrency(remaining, project.currency)}).`,
      );
      return;
    }

    setAllocating(true);
    try {
      const updated = await projectService.allocateBudget(project.id, {
        amount: Number(trimmed).toFixed(2),
      });
      const becameActive = project.status === 'Draft' && updated.status === 'Active';
      setProject(updated);
      setBudgetOpen(false);
      setFeedback({
        tone: 'success',
        message: becameActive
          ? `Allocated ${formatCurrency(trimmed, updated.currency)} on-chain. Project is now Active.`
          : `Allocated ${formatCurrency(trimmed, updated.currency)} and anchored BudgetAllocated on-chain.`,
        txHash: updated.latest_tx_hash,
      });
      if (activeTab === 'audit-trail') {
        void fetchAuditTrail();
      }
    } catch (error) {
      const apiErr = extractApiError(error, 'Could not allocate budget.');
      setBudgetError(apiErr.message);
    } finally {
      setAllocating(false);
    }
  }

  async function handleAssignOfficer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    setOfficerError(null);

    if (!selectedOfficerId) {
      setOfficerError('Select a Department Officer to assign.');
      return;
    }

    setAssigning(true);
    try {
      const updated = await projectService.assignOfficer(project.id, {
        officer_id: selectedOfficerId,
      });
      const becameActive = project.status === 'Draft' && updated.status === 'Active';
      setProject(updated);
      setOfficerOpen(false);
      setFeedback({
        tone: 'success',
        message: becameActive
          ? `Assigned ${updated.assigned_officer?.full_name ?? 'officer'}. Project is now Active.`
          : `Assigned ${updated.assigned_officer?.full_name ?? 'officer'} to this project.`,
      });
    } catch (error) {
      const apiErr = extractApiError(error, 'Could not assign officer.');
      setOfficerError(apiErr.message);
    } finally {
      setAssigning(false);
    }
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    setEditError(null);

    const parsed = editProjectSchema.safeParse({
      name: editName,
      description: editDescription,
      category: editCategory,
      state: editStateName,
      city: editCity,
      region_district: editRegion,
      site_address: editSiteAddress,
      expected_end_date: editEndDate,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setEditFieldErrors(next);
      return;
    }

    if (parsed.data.expected_end_date < project.start_date) {
      setEditFieldErrors({
        expected_end_date: 'Expected end date must be on or after the start date.',
      });
      return;
    }

    setEditFieldErrors({});
    setSavingEdit(true);
    try {
      const updated = await projectService.update(project.id, parsed.data);
      setProject(updated);
      setEditOpen(false);
      setFeedback({
        tone: 'success',
        message: 'Project details updated.',
      });
    } catch (error) {
      const apiErr = extractApiError(error, 'Could not update project details.');
      setEditError(apiErr.message);
      if (Object.keys(apiErr.fieldErrors).length > 0) {
        setEditFieldErrors(apiErr.fieldErrors);
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmComplete() {
    if (!project) return;
    setCompleteError(null);
    setCompleting(true);
    try {
      const updated = await projectService.complete(project.id);
      setProject(updated);
      setCompleteOpen(false);
      setFeedback({
        tone: 'success',
        message: 'Project marked Completed and anchored ProjectCompleted on-chain.',
        txHash: updated.latest_tx_hash,
      });
      if (activeTab === 'audit-trail') {
        void fetchAuditTrail();
      }
    } catch (error) {
      const apiErr = extractApiError(error, 'Could not complete project.');
      setCompleteError(apiErr.message);
    } finally {
      setCompleting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton className="h-10 w-72 rounded-md" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  }

  if (loadError || !project) {
    return (
      <div className="flex flex-col gap-6">
        <Button variant="secondary" size="sm" asChild className="self-start">
          <Link to="/projects">
            <ArrowLeft aria-hidden="true" />
            Back to projects
          </Link>
        </Button>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <AlertCircle className="size-6 text-danger" aria-hidden="true" />
            <p className="text-sm text-danger">{loadError || 'Project not found.'}</p>
            <Button variant="secondary" size="sm" onClick={() => void fetchProject()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalBudgetNum = toNumber(project.total_budget);
  const allocatedBudgetNum = toNumber(project.allocated_budget);
  const remainingBudgetNum = Math.max(0, Number((totalBudgetNum - allocatedBudgetNum).toFixed(2)));
  const allocatedPct =
    totalBudgetNum > 0 ? Math.min(100, (allocatedBudgetNum / totalBudgetNum) * 100) : 0;
  const activeMilestoneCount = Math.max(
    0,
    project.milestone_count - project.completed_milestone_count - project.overdue_milestone_count,
  );
  const hasOfficer = project.assigned_officer !== null;
  const hasBudget = allocatedBudgetNum > 0;
  const currency = project.currency;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[28px] font-medium leading-tight">{project.name}</h1>
            <Badge variant={projectStatusVariant(project.status)}>{project.status}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="font-mono text-subtle">{project.project_code}</span>
            {project.on_chain_id !== null ? (
              <span className="font-mono">On-chain #{project.on_chain_id}</span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden="true" />
              {formatProjectLocation(project)}
            </span>
            <span>{project.category}</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Calendar className="size-3.5" aria-hidden="true" />
              {formatDate(project.start_date)} – {formatDate(project.expected_end_date)}
            </span>
          </div>
        </div>

        {isGovAdmin && project.status !== 'Completed' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={openBudgetDialog}
              disabled={remainingBudgetNum <= 0}
              title={
                remainingBudgetNum <= 0
                  ? 'Full project budget has already been allocated.'
                  : undefined
              }
            >
              <Wallet aria-hidden="true" />
              Allocate budget
            </Button>
            <Button variant="secondary" size="sm" onClick={openOfficerDialog}>
              <UserCheck aria-hidden="true" />
              {hasOfficer ? 'Reassign officer' : 'Assign officer'}
            </Button>
            <Button variant="secondary" size="sm" onClick={openEditDialog}>
              <Pencil aria-hidden="true" />
              Edit
            </Button>
            {project.status === 'Active' ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCompleteError(null);
                  setCompleteOpen(true);
                }}
              >
                <Flag aria-hidden="true" />
                Complete project
              </Button>
            ) : null}
            {project.status === 'Active' ? (
              <Button variant="secondary" size="sm" onClick={() => setEscalateOpen(true)}>
                <ShieldAlert aria-hidden="true" />
                Escalate to Auditor
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {/* Feedback Banner */}
      {feedback ? (
        <div
          role="status"
          className={
            feedback.tone === 'success'
              ? 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-success'
              : 'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger'
          }
        >
          <div className="flex flex-col gap-1">
            <span>{feedback.message}</span>
            {feedback.txHash ? (
              <div className="inline-flex items-center gap-1.5 font-mono text-xs opacity-90">
                <span>Tx: {truncateHex(feedback.txHash, 12, 8)}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyTx(feedback.txHash!)}
                  aria-label="Copy transaction hash"
                  className="inline-flex items-center gap-1 rounded-sm px-1 py-0.5 hover:underline"
                >
                  {copiedTx ? (
                    <>
                      <Check className="size-3" aria-hidden="true" />
                      <span className="font-sans">Copied</span>
                    </>
                  ) : (
                    <Copy className="size-3" aria-hidden="true" />
                  )}
                </button>
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="rounded-sm p-0.5 opacity-80 transition-opacity hover:opacity-100"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Draft Activation Checklist */}
      {project.status === 'Draft' ? (
        <Card className="border-accent/30 bg-accent/5">
          <CardContent className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1">
              <h2 className="text-sm font-medium text-foreground">
                Project activation prerequisites (Draft → Active)
              </h2>
              <p className="text-xs text-subtle">
                Complete both items below to activate this project automatically so the assigned
                Department Officer can define milestones.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3.5 py-3">
                <div className="flex items-center gap-2.5">
                  {hasOfficer ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-foreground">
                      Assign Department Officer
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {project.assigned_officer
                        ? project.assigned_officer.full_name
                        : 'Not assigned yet'}
                    </span>
                  </div>
                </div>
                {isGovAdmin && !hasOfficer ? (
                  <Button variant="secondary" size="sm" onClick={openOfficerDialog}>
                    Assign
                  </Button>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3.5 py-3">
                <div className="flex items-center gap-2.5">
                  {hasBudget ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <div className="flex flex-col">
                    <span className="text-xs font-medium text-foreground">
                      Allocate initial budget
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {hasBudget
                        ? `${formatCurrency(project.allocated_budget, currency)} allocated`
                        : 'No budget allocated yet'}
                    </span>
                  </div>
                </div>
                {isGovAdmin && !hasBudget ? (
                  <Button size="sm" onClick={openBudgetDialog}>
                    Allocate
                  </Button>
                ) : null}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <div className="overflow-x-auto">
          <TabsList className="min-w-max">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="milestones">
              Milestones
              <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">
                ({project.milestone_count})
              </span>
            </TabsTrigger>
            <TabsTrigger value="finances">Finances</TabsTrigger>
            <TabsTrigger value="evidence">Evidence</TabsTrigger>
            <TabsTrigger value="audit-trail">Audit trail</TabsTrigger>
          </TabsList>
        </div>

        {/* Overview Tab */}
        <TabsContent value="overview" className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="flex flex-col gap-1 p-5">
                <span className="text-xs text-muted-foreground">Total budget ({currency})</span>
                <span className="text-2xl font-medium tabular-nums">
                  {formatCurrency(project.total_budget, currency)}
                </span>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-1 p-5">
                <span className="text-xs text-muted-foreground">Allocated budget</span>
                <span className="text-2xl font-medium tabular-nums">
                  {formatCurrency(project.allocated_budget, currency)}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatPercent(allocatedPct)} of ceiling
                </span>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-1 p-5">
                <span className="text-xs text-muted-foreground">Approved disbursed</span>
                <span className="text-2xl font-medium tabular-nums">
                  {formatCurrency(project.approved_released_amount, currency)}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatPercent(project.financial_utilization_pct)} utilization
                </span>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex flex-col gap-1 p-5">
                <span className="text-xs text-muted-foreground">Milestones</span>
                <span className="text-2xl font-medium tabular-nums">
                  {project.completed_milestone_count} / {project.milestone_count}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {project.overdue_milestone_count > 0
                    ? `${project.overdue_milestone_count} missed / overdue`
                    : 'None overdue'}
                </span>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Money released and work done over time</CardTitle>
              <CardDescription>
                When money runs far ahead of the work, the project needs a closer look.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <MoneyBar
                    percent={project.financial_utilization_pct}
                    released={project.approved_released_amount}
                    total={project.total_budget}
                    currency={project.currency}
                  />
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Approved releases as a share of the{' '}
                    {formatCurrency(project.total_budget, currency)} total budget.
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  <WorkBar percent={project.physical_progress_pct} />
                  <p className="text-xs text-muted-foreground">
                    Average of the Officer&apos;s progress inspections across all milestones.
                  </p>
                </div>
              </div>
              {/* A new release or progress entry changes the key, so the chart loads again */}
              <ProjectProgressHistory
                key={`${project.financial_utilization_pct}-${project.physical_progress_pct}`}
                projectId={project.id}
                fetchHistory={projectService.progressHistory}
              />
            </CardContent>
          </Card>

          {isGovAdmin || user?.role === 'AUDITOR' ? (
            <div className="grid items-start gap-6 xl:grid-cols-2">
              <ProjectRiskSummary projectId={project.id} canInvestigate={!isGovAdmin} />
              <ProjectFindings projectId={project.id} />
            </div>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Project profile &amp; site address</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div>
                <h4 className="text-xs font-medium text-muted-foreground">Scope description</h4>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                  {project.description}
                </p>
              </div>

              <dl className="grid grid-cols-1 gap-4 border-t pt-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div className="sm:col-span-2 lg:col-span-3">
                  <dt className="text-xs text-muted-foreground">Site / project address</dt>
                  <dd className="mt-1 text-foreground">
                    {project.site_address || (
                      <span className="text-muted-foreground">Not specified yet</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">State</dt>
                  <dd className="mt-1 text-foreground">{project.state || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">City</dt>
                  <dd className="mt-1 text-foreground">{project.city || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">District / region</dt>
                  <dd className="mt-1 text-foreground">{project.region_district}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Assigned Department Officer</dt>
                  <dd className="mt-1 font-medium text-foreground">
                    {project.assigned_officer ? (
                      <>
                        <span>{project.assigned_officer.full_name}</span>
                        <span className="block text-xs font-normal text-muted-foreground">
                          {project.assigned_officer.email}
                        </span>
                      </>
                    ) : (
                      <span className="font-normal text-muted-foreground">Unassigned</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Created by</dt>
                  <dd className="mt-1 font-medium text-foreground">
                    {project.creator ? (
                      <>
                        <span>{project.creator.full_name}</span>
                        <span className="block text-xs font-normal text-muted-foreground">
                          {project.creator.email}
                        </span>
                      </>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Delivery window</dt>
                  <dd className="mt-1 tabular-nums text-foreground">
                    {formatDate(project.start_date)} → {formatDate(project.expected_end_date)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Category</dt>
                  <dd className="mt-1 text-foreground">{project.category}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Budget currency</dt>
                  <dd className="mt-1 font-mono text-xs text-foreground">{currency}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Last updated</dt>
                  <dd className="mt-1 tabular-nums text-foreground">
                    {formatDate(project.updated_at)}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <ProjectFundReleasesPanel
            key={project.id}
            project={project}
            onProjectChanged={() => {
              void fetchProject();
              if (auditLoaded) {
                void fetchAuditTrail();
              }
            }}
            onFeedback={setFeedback}
          />
        </TabsContent>

        {/* Milestones Tab */}
        <TabsContent value="milestones" className="flex flex-col gap-6">
          <ProjectMilestonesPanel
            key={project.id}
            project={project}
            onProjectChanged={() => {
              void fetchProject();
              if (auditLoaded) {
                void fetchAuditTrail();
              }
            }}
            onFeedback={setFeedback}
          />
        </TabsContent>

        {/* Finances Tab */}
        <TabsContent value="finances" className="flex flex-col gap-6">
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div>
                <CardTitle>Budget allocation &amp; disbursement summary ({currency})</CardTitle>
                <CardDescription>
                  Financial utilization is computed strictly from approved fund releases divided by
                  total project budget.
                </CardDescription>
              </div>
              {isGovAdmin && project.status !== 'Completed' && remainingBudgetNum > 0 ? (
                <Button size="sm" onClick={openBudgetDialog}>
                  <Wallet aria-hidden="true" />
                  Allocate budget
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <BudgetBar
                currency={currency}
                total={project.total_budget}
                allocated={project.allocated_budget}
                released={project.approved_released_amount}
              />
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg border p-4">
                  <dt className="text-xs text-muted-foreground">Total budget ceiling</dt>
                  <dd className="mt-1 text-xl font-medium tabular-nums text-foreground">
                    {formatCurrency(project.total_budget, currency)}
                  </dd>
                </div>
                <div className="rounded-lg border p-4">
                  <dt className="text-xs text-muted-foreground">Allocated budget</dt>
                  <dd className="mt-1 text-xl font-medium tabular-nums text-foreground">
                    {formatCurrency(project.allocated_budget, currency)}
                  </dd>
                </div>
                <div className="rounded-lg border p-4">
                  <dt className="text-xs text-muted-foreground">Remaining unallocated</dt>
                  <dd className="mt-1 text-xl font-medium tabular-nums text-subtle">
                    {formatCurrency(remainingBudgetNum, currency)}
                  </dd>
                </div>
                <div className="rounded-lg border p-4">
                  <dt className="text-xs text-muted-foreground">Approved fund releases</dt>
                  <dd className="mt-1 text-xl font-medium tabular-nums text-success">
                    {formatCurrency(project.approved_released_amount, currency)}
                  </dd>
                </div>
                <div className="rounded-lg border p-4">
                  <dt className="text-xs text-muted-foreground">Financial utilization</dt>
                  <dd className="mt-1 text-xl font-medium tabular-nums text-accent">
                    {formatPercent(project.financial_utilization_pct)}
                  </dd>
                </div>
                <div className="rounded-lg border p-4">
                  <dt className="text-xs text-muted-foreground">Unresolved release requests</dt>
                  <dd className="mt-1 text-xl font-medium tabular-nums text-foreground">
                    {project.pending_release_count}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <ProjectFundReleasesPanel
            key={project.id}
            project={project}
            onProjectChanged={() => {
              void fetchProject();
              if (auditLoaded) {
                void fetchAuditTrail();
              }
            }}
            onFeedback={setFeedback}
          />
        </TabsContent>

        {/* Evidence & IPFS Documents Tab */}
        <TabsContent value="evidence" className="flex flex-col gap-6">
          <ProjectDocumentsPanel
            key={project.id}
            project={project}
            onFeedback={(message) => setFeedback({ tone: 'success', message })}
          />
        </TabsContent>

        {/* Audit Trail Tab */}
        <TabsContent value="audit-trail" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Landmark className="size-4 text-accent" aria-hidden="true" />
              <span className="tabular-nums">
                {auditLoaded
                  ? `${auditTotal} confirmed on-chain event${auditTotal === 1 ? '' : 's'} indexed`
                  : 'Loading confirmed smart contract events…'}
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void fetchAuditTrail()}
              disabled={auditLoading}
            >
              <RefreshCw
                className={auditLoading ? 'size-3.5 animate-spin' : 'size-3.5'}
                aria-hidden="true"
              />
              Refresh ledger
            </Button>
          </div>

          <AuditTrailTimeline
            events={auditEvents}
            currency={currency}
            loading={auditLoading}
            error={auditError}
            onRetry={() => void fetchAuditTrail()}
          />
        </TabsContent>
      </Tabs>

      {isGovAdmin ? (
        <EscalateDialog
          project={project}
          open={escalateOpen}
          onOpenChange={setEscalateOpen}
          onEscalated={() =>
            setFeedback({
              tone: 'success',
              message: 'Concern sent to the Auditor. Follow it on the Escalations page.',
            })
          }
        />
      ) : null}

      {/* Allocate Budget Dialog */}
      <Dialog open={budgetOpen} onOpenChange={setBudgetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Allocate project budget</DialogTitle>
            <DialogDescription>
              Allocates funds up to the project ceiling and anchors{' '}
              <code className="font-mono text-foreground">BudgetAllocated</code> on-chain.
            </DialogDescription>
          </DialogHeader>

          <form className="flex flex-col gap-4" onSubmit={handleAllocateBudget} noValidate>
            {budgetError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{budgetError}</span>
              </div>
            ) : null}

            <dl className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/40 p-3 text-xs tabular-nums">
              <div>
                <dt className="text-muted-foreground">Total ceiling</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {formatCurrency(project.total_budget, currency)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Allocated</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {formatCurrency(project.allocated_budget, currency)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Remaining</dt>
                <dd className="mt-0.5 font-medium text-accent">
                  {formatCurrency(remainingBudgetNum, currency)}
                </dd>
              </div>
            </dl>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="allocate-amount">Allocation amount ({currency})</Label>
              <BudgetAmountInput
                id="allocate-amount"
                value={budgetAmount}
                onChange={(digits) => {
                  setBudgetAmount(digits);
                  setBudgetError(null);
                }}
                currency={currency}
                step={1000}
                max={remainingBudgetNum}
                disabled={allocating}
                invalid={Boolean(budgetError)}
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setBudgetOpen(false)}
                disabled={allocating}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={allocating}>
                {allocating ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Anchoring…
                  </>
                ) : (
                  'Confirm allocation'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Assign Officer Dialog */}
      <Dialog open={officerOpen} onOpenChange={setOfficerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {hasOfficer ? 'Reassign Department Officer' : 'Assign Department Officer'}
            </DialogTitle>
            <DialogDescription>
              The assigned officer owns milestone definition, site progress updates, and initial
              verification for this project.
            </DialogDescription>
          </DialogHeader>

          <form className="flex flex-col gap-4" onSubmit={handleAssignOfficer} noValidate>
            {officerError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{officerError}</span>
              </div>
            ) : null}

            {/* Fixed min-height prevents layout jump during dialog-in animation */}
            <div className="min-h-[68px]">
              {officersLoading && officers.length === 0 ? (
                <div className="flex flex-col gap-1.5">
                  <Label>Department Officer</Label>
                  <Skeleton className="h-9 w-full rounded-md" />
                </div>
              ) : officersFetchError && officers.length === 0 ? (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 p-3.5 text-xs text-danger"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>{officersFetchError}</span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void loadOfficers()}
                    disabled={officersLoading}
                  >
                    Retry
                  </Button>
                </div>
              ) : officersLoaded && officers.length === 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3.5 text-xs text-subtle">
                  <span>
                    No active Department Officer accounts were found. Ask the Platform Admin to
                    create a Department Officer account under Users first.
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void loadOfficers()}
                    disabled={officersLoading}
                  >
                    Refresh
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="select-officer">Department Officer</Label>
                    <button
                      type="button"
                      onClick={() => void loadOfficers()}
                      disabled={officersLoading}
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                    >
                      <RefreshCw
                        className={officersLoading ? 'size-3 animate-spin' : 'size-3'}
                        aria-hidden="true"
                      />
                      Refresh list
                    </button>
                  </div>
                  <Select
                    value={selectedOfficerId}
                    onValueChange={(value) => {
                      setSelectedOfficerId(value);
                      setOfficerError(null);
                    }}
                    disabled={assigning}
                  >
                    <SelectTrigger id="select-officer">
                      <SelectValue placeholder="Choose an active Department Officer" />
                    </SelectTrigger>
                    <SelectContent>
                      {officers.map((officer) => (
                        <SelectItem key={officer.id} value={officer.id}>
                          {officer.full_name} ({officer.email})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {officersFetchError ? (
                    <p role="alert" className="text-xs text-danger">
                      {officersFetchError}{' '}
                      <button
                        type="button"
                        onClick={() => void loadOfficers()}
                        disabled={officersLoading}
                        className="underline hover:no-underline"
                      >
                        Retry
                      </button>
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setOfficerOpen(false)}
                disabled={assigning}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  assigning || (officersLoading && officers.length === 0) || officers.length === 0
                }
              >
                {assigning ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  'Assign officer'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Project Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit project details</DialogTitle>
            <DialogDescription>
              Update descriptive metadata, site address, or extend the expected completion date.
            </DialogDescription>
          </DialogHeader>

          <form className="flex flex-col gap-4" onSubmit={handleSaveEdit} noValidate>
            {editError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{editError}</span>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-project-name">Project name</Label>
              <Input
                id="edit-project-name"
                value={editName}
                onChange={(e) => {
                  setEditName(e.target.value);
                  clearEditFieldError('name');
                }}
                aria-invalid={Boolean(editFieldErrors.name)}
                disabled={savingEdit}
              />
              {editFieldErrors.name ? (
                <p className="text-xs text-danger">{editFieldErrors.name}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-project-category">Category</Label>
                <Select
                  value={editCategory}
                  onValueChange={(value) => {
                    setEditCategory(value);
                    clearEditFieldError('category');
                  }}
                  disabled={savingEdit}
                >
                  <SelectTrigger id="edit-project-category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APPROVED_PROJECT_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-project-end-date">Expected end date</Label>
                <DatePicker
                  id="edit-project-end-date"
                  value={editEndDate}
                  onChange={(iso) => {
                    setEditEndDate(iso);
                    clearEditFieldError('expected_end_date');
                  }}
                  minDate={project.start_date}
                  placeholder="Select expected end date"
                  invalid={Boolean(editFieldErrors.expected_end_date)}
                  disabled={savingEdit}
                />
                {editFieldErrors.expected_end_date ? (
                  <p className="text-xs text-danger">{editFieldErrors.expected_end_date}</p>
                ) : null}
              </div>
            </div>

            <IndiaLocationFields
              idPrefix="edit-project"
              stateValue={editStateName}
              cityValue={editCity}
              districtValue={editRegion}
              onStateChange={(value) => {
                setEditStateName(value);
                clearEditFieldError('state');
              }}
              onCityChange={(value) => {
                setEditCity(value);
                clearEditFieldError('city');
              }}
              onDistrictChange={(value) => {
                setEditRegion(value);
                clearEditFieldError('region_district');
              }}
              stateError={editFieldErrors.state}
              cityError={editFieldErrors.city}
              districtError={editFieldErrors.region_district}
              disabled={savingEdit}
            />

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-project-site-address">Site / project address</Label>
              <Textarea
                id="edit-project-site-address"
                rows={2}
                className="min-h-[68px]"
                value={editSiteAddress}
                onChange={(e) => {
                  setEditSiteAddress(e.target.value);
                  clearEditFieldError('site_address');
                }}
                aria-invalid={Boolean(editFieldErrors.site_address)}
                disabled={savingEdit}
              />
              {editFieldErrors.site_address ? (
                <p className="text-xs text-danger">{editFieldErrors.site_address}</p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-project-description">Scope description</Label>
              <Textarea
                id="edit-project-description"
                rows={3}
                value={editDescription}
                onChange={(e) => {
                  setEditDescription(e.target.value);
                  clearEditFieldError('description');
                }}
                aria-invalid={Boolean(editFieldErrors.description)}
                disabled={savingEdit}
              />
              {editFieldErrors.description ? (
                <p className="text-xs text-danger">{editFieldErrors.description}</p>
              ) : null}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditOpen(false)}
                disabled={savingEdit}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? (
                  <>
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  'Save changes'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Complete Project Confirmation Dialog */}
      <Dialog open={completeOpen} onOpenChange={setCompleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark project as Completed?</DialogTitle>
            <DialogDescription>
              This anchors <code className="font-mono text-foreground">ProjectCompleted</code> on
              the blockchain and locks the project as read-only.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3 text-xs text-subtle">
            {completeError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{completeError}</span>
              </div>
            ) : null}

            <div className="rounded-lg border bg-muted/40 p-3.5">
              <p className="font-medium text-foreground">Completion preconditions</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                <li>
                  No Active milestones remain ({activeMilestoneCount} active right now; Missed /
                  Overdue milestones do not block closure).
                </li>
                <li>
                  No unresolved fund release requests remain ({project.pending_release_count}{' '}
                  pending right now).
                </li>
              </ul>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCompleteOpen(false)}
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
                'Complete project'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
