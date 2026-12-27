import { AlertCircle, ArrowUpRight, Building2, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/hooks/useAuth';
import { formatCurrency, formatPercent, formatProjectLocation } from '@/lib/format';
import type { Role } from '@/lib/roles';
import { projectStatusVariant } from '@/pages/projects/projectStatus';
import { extractApiError } from '@/services/api';
import { projectService } from '@/services/projectService';
import {
  APPROVED_PROJECT_CATEGORIES,
  PROJECT_STATUSES,
  type Project,
  type ProjectListParams,
  type ProjectStatus,
} from '@/types/project';

const PAGE_SIZE = 15;

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  GOVERNMENT_ADMIN:
    'Create public infrastructure projects, allocate budgets, assign officers, and monitor delivery.',
  DEPARTMENT_OFFICER:
    'Infrastructure projects assigned to you for milestone tracking, progress updates, and verification.',
  CONTRACTOR:
    'Active and completed public infrastructure projects open for milestone work and fund release requests.',
  AUDITOR:
    'Read-only portfolio view of all projects, financial utilization, physical progress, and blockchain audit trails.',
  PLATFORM_ADMIN: 'Projects are restricted to operational roles.',
};

type StatusFilterValue = 'ALL' | ProjectStatus;
type CategoryFilterValue = 'ALL' | string;

export function ProjectListPage() {
  const { user } = useAuth();
  const isGovAdmin = user?.role === 'GOVERNMENT_ADMIN';
  const isContractor = user?.role === 'CONTRACTOR';

  const [projects, setProjects] = useState<Project[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterValue>('ALL');
  const [regionInput, setRegionInput] = useState('');

  const availableStatuses = useMemo(
    () => (isContractor ? PROJECT_STATUSES.filter((s) => s !== 'Draft') : PROJECT_STATUSES),
    [isContractor],
  );

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const params: ProjectListParams = { page, page_size: PAGE_SIZE };
    if (statusFilter !== 'ALL') params.status = statusFilter;
    if (categoryFilter !== 'ALL') params.category = categoryFilter;
    if (regionInput.trim()) params.region_district = regionInput.trim();
    if (searchInput.trim()) params.search = searchInput.trim();

    try {
      const response = await projectService.list(params);
      setProjects(response.items);
      setTotal(response.total);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to load infrastructure projects.');
      setLoadError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, categoryFilter, regionInput, searchInput]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchProjects();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [fetchProjects]);

  const counts = useMemo(() => {
    let active = 0;
    let draft = 0;
    let completed = 0;
    for (const item of projects) {
      if (item.status === 'Active') active += 1;
      else if (item.status === 'Draft') draft += 1;
      else if (item.status === 'Completed') completed += 1;
    }
    return { active, draft, completed };
  }, [projects]);

  const hasActiveFilters =
    statusFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    regionInput.trim() !== '' ||
    searchInput.trim() !== '';

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, page * PAGE_SIZE);

  function clearFilters() {
    setSearchInput('');
    setStatusFilter('ALL');
    setCategoryFilter('ALL');
    setRegionInput('');
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Projects"
        description={user ? ROLE_DESCRIPTIONS[user.role] : 'Browse infrastructure projects.'}
        actions={
          isGovAdmin ? (
            <Button size="sm" asChild>
              <Link to="/projects/new">
                <Plus aria-hidden="true" />
                New project
              </Link>
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Matching projects</span>
            <span className="text-2xl font-medium tabular-nums">{loading ? '—' : total}</span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Active in view</span>
            <span className="text-2xl font-medium tabular-nums text-success">
              {loading ? '—' : counts.active}
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Draft in view</span>
            <span className="text-2xl font-medium tabular-nums text-subtle">
              {loading ? '—' : counts.draft}
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex flex-col gap-1 p-5">
            <span className="text-xs text-muted-foreground">Completed in view</span>
            <span className="text-2xl font-medium tabular-nums text-muted-foreground">
              {loading ? '—' : counts.completed}
            </span>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by project name, code, city, state, or district"
                aria-label="Search projects"
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  setStatusFilter(value as StatusFilterValue);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-[150px]" aria-label="Filter by status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  {availableStatuses.map((itemStatus) => (
                    <SelectItem key={itemStatus} value={itemStatus}>
                      {itemStatus}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={categoryFilter}
                onValueChange={(value) => {
                  setCategoryFilter(value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-[170px]" aria-label="Filter by category">
                  <SelectValue placeholder="All categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All categories</SelectItem>
                  {APPROVED_PROJECT_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Input
                value={regionInput}
                onChange={(e) => {
                  setRegionInput(e.target.value);
                  setPage(1);
                }}
                placeholder="State / city / district"
                aria-label="Filter by location"
                className="w-[160px]"
              />

              {hasActiveFilters ? (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  Clear
                </Button>
              ) : null}
            </div>
          </div>

          {loadError ? (
            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <AlertCircle className="size-6 text-danger" aria-hidden="true" />
              <p className="text-sm text-danger">{loadError}</p>
              <Button variant="secondary" size="sm" onClick={() => void fetchProjects()}>
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="flex flex-col gap-3 p-4" aria-busy="true">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-12 w-full rounded-md" />
              ))}
            </div>
          ) : projects.length === 0 ? (
            <EmptyState
              icon={Building2}
              title={hasActiveFilters ? 'No matching projects' : 'No infrastructure projects yet'}
              description={
                hasActiveFilters
                  ? 'Adjust your search query or clear the active filters to view available projects.'
                  : isGovAdmin
                    ? 'Create your first public infrastructure project to anchor its budget on-chain.'
                    : 'Projects available to your role will appear here once created and activated.'
              }
              action={
                hasActiveFilters ? (
                  <Button variant="secondary" size="sm" onClick={clearFilters}>
                    Reset filters
                  </Button>
                ) : isGovAdmin ? (
                  <Button size="sm" asChild>
                    <Link to="/projects/new">
                      <Plus aria-hidden="true" />
                      New project
                    </Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Project</TableHead>
                    <TableHead>Category &amp; location</TableHead>
                    <TableHead>Allocated / budget</TableHead>
                    <TableHead>Financial vs physical</TableHead>
                    <TableHead>Officer</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {projects.map((project) => (
                    <TableRow key={project.id}>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <Link
                            to={`/projects/${project.id}/manage`}
                            className="font-medium text-foreground transition-colors hover:text-accent"
                          >
                            {project.name}
                          </Link>
                          <span className="font-mono text-xs text-muted-foreground">
                            {project.project_code}
                            {project.on_chain_id !== null ? ` · #${project.on_chain_id}` : ''}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className="text-sm text-foreground">{project.category}</span>
                          <span className="text-xs text-muted-foreground">
                            {formatProjectLocation(project)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5 tabular-nums">
                          <span className="text-sm font-medium text-foreground">
                            {formatCurrency(project.allocated_budget, project.currency)}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            of {formatCurrency(project.total_budget, project.currency)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex min-w-[150px] flex-col gap-2">
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                              <span className="text-muted-foreground">Financial</span>
                              <span className="font-medium text-foreground">
                                {formatPercent(project.financial_utilization_pct)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-accent transition-[width]"
                                style={{
                                  width: `${Math.min(100, Math.max(0, project.financial_utilization_pct))}%`,
                                }}
                              />
                            </div>
                          </div>
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                              <span className="text-muted-foreground">Physical</span>
                              <span className="font-medium text-foreground">
                                {formatPercent(project.physical_progress_pct)}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-success transition-[width]"
                                style={{
                                  width: `${Math.min(100, Math.max(0, project.physical_progress_pct))}%`,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        {project.assigned_officer ? (
                          <span className="text-sm text-foreground">
                            {project.assigned_officer.full_name}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">Unassigned</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={projectStatusVariant(project.status)}>
                          {project.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" asChild>
                          <Link to={`/projects/${project.id}/manage`}>
                            Open
                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {total > PAGE_SIZE ? (
                <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    Showing {rangeStart}–{rangeEnd} of {total} projects
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <span className="tabular-nums">
                      Page {page} of {totalPages}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
