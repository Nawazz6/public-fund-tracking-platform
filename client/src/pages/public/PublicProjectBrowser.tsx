import { ArrowRight, Building2, Clock, ListFilter, MapPin } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { Pagination } from '@/components/shared/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { toNumber } from '@/lib/format';
import { MoneyBar, WorkBar } from '@/components/shared/ProgressBars';
import { formatPublicLocation } from '@/pages/public/publicLocation';
import { useProjectFilters } from '@/pages/public/useProjectFilters';
import { publicService } from '@/services/publicService';
import {
  PUBLIC_PROJECT_STATUSES,
  type PublicProject,
  type PublicProjectFilters,
} from '@/types/public';

const ALL = 'ALL';

interface FilterSelectProps {
  label: string;
  allLabel: string;
  value: string;
  options: readonly string[];
  icon?: ReactNode;
  onChange: (value: string) => void;
}

function FilterSelect({ label, allLabel, value, options, icon, onChange }: FilterSelectProps) {
  // A bookmarked choice stays visible even when no project uses it any more
  const choices = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <Select value={value || ALL} onValueChange={(next) => onChange(next === ALL ? '' : next)}>
      <SelectTrigger aria-label={label} className="h-11 w-full px-4 text-base sm:w-auto [&>span]:flex-1 [&>span]:text-left">
        {icon}
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="w-auto min-w-[var(--radix-select-trigger-width)]">
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {choices.map((choice) => (
          <SelectItem key={choice} value={choice}>
            {choice}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The one thing a citizen should know next about a project. */
function ProjectNote({ project }: { project: PublicProject }) {
  const overdue = project.overdue_milestone_count;
  if (project.status === 'Completed') return <p className="text-success">Project completed</p>;
  if (overdue > 0) {
    return (
      <p className="flex items-center gap-1.5 text-warning">
        <Clock className="size-4 shrink-0" aria-hidden="true" />
        {overdue === 1 ? '1 milestone is overdue' : `${overdue} milestones are overdue`}
      </p>
    );
  }
  return (
    <p className="text-subtle">
      {toNumber(project.released_amount) > 0 ? 'Work in progress' : 'No money released yet'}
    </p>
  );
}

function ProjectCard({ project }: { project: PublicProject }) {
  const navigate = useNavigate();
  return (
    <Card className="group relative flex h-full flex-col gap-5 p-5 transition-colors hover:border-foreground/40 sm:p-6">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <h3 className="min-w-0 max-w-full break-words text-xl font-medium leading-7">
            <Link
              to={`/projects/${project.id}`}
              className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {project.name}
            </Link>
          </h3>
          <p className="flex items-center gap-3 text-sm leading-7 text-muted-foreground">
            {project.project_code}
            <Badge variant="neutral">{project.category}</Badge>
          </p>
        </div>
        <p className="flex items-start gap-1.5 text-base text-subtle">
          <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{formatPublicLocation(project)}</span>
        </p>
      </div>
      {/* Above the card-wide link, so the bars can be pointed at. A click still opens the project. */}
      <div
        className="relative z-10 flex cursor-pointer flex-col gap-4"
        onClick={() => navigate(`/projects/${project.id}`)}
      >
        <MoneyBar
          plain
          percent={project.financial_utilization_pct}
          released={project.released_amount}
          total={project.total_budget}
          currency={project.currency}
        />
        <WorkBar plain percent={project.physical_progress_pct} />
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-base">
        <ProjectNote project={project} />
        {/* The project name is the real link, and it covers the whole card */}
        <span
          className="flex items-center gap-1.5 font-medium text-link underline-offset-4 group-hover:underline"
          aria-hidden="true"
        >
          View details
          <ArrowRight className="size-4" />
        </span>
      </div>
    </Card>
  );
}

interface PublicProjectBrowserProps {
  regions: readonly string[];
  categories: readonly string[];
}

/** The list of public projects. The search box itself is in `PublicProjectSearch`. */
export function PublicProjectBrowser({ regions, categories }: PublicProjectBrowserProps) {
  const { filters, update } = useProjectFilters();
  const { search, region, category, status, overdue, page } = filters;

  const load = useCallback(() => {
    const query: PublicProjectFilters = { page };
    if (search) query.search = search;
    if (region) query.region = region;
    if (category) query.category = category;
    if (status) query.status = status;
    if (overdue) query.overdue = true;
    return publicService.listProjects(query);
  }, [page, search, region, category, status, overdue]);
  const { data, error, reload } = useAsyncData(load, 'Projects could not be loaded.');

  const isFiltered = Boolean(search || region || category || status || overdue);
  const clear = () => update({ search: '', region: '', category: '', status: '', overdue: '' });

  return (
    <section
      id="projects"
      aria-labelledby="projects-heading"
      className="flex scroll-mt-8 flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="flex items-baseline gap-3">
          <h2 id="projects-heading" className="text-2xl font-medium leading-8">
            Projects
          </h2>
          <p role="status" className={isFiltered ? 'text-base text-subtle' : 'sr-only'}>
            {data
              ? `${data.total} ${data.total === 1 ? 'project' : 'projects'}`
              : error
                ? ''
                : 'Loading…'}
          </p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          {isFiltered ? (
            <Button variant="ghost" size="lg" onClick={clear}>
              Clear
            </Button>
          ) : null}
          <FilterSelect
            label="Region"
            allLabel="All regions"
            value={region}
            options={regions}
            onChange={(value) => update({ region: value })}
          />
          <FilterSelect
            label="Status"
            allLabel="All statuses"
            value={status ?? ''}
            options={PUBLIC_PROJECT_STATUSES}
            onChange={(value) => update({ status: value })}
          />
          <FilterSelect
            label="Category"
            allLabel="All categories"
            value={category}
            options={categories}
            icon={<ListFilter className="size-4 shrink-0" aria-hidden="true" />}
            onChange={(value) => update({ category: value })}
          />
        </div>
      </div>

      {error ? (
        <Card>
          <LoadError message={error} onRetry={() => void reload()} />
        </Card>
      ) : data === null ? (
        <div
          className="grid gap-6 md:grid-cols-2"
          aria-busy="true"
          aria-label="Loading projects"
        >
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      ) : data.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Building2}
            title={
              isFiltered
                ? 'No matching projects'
                : page > 1
                  ? 'Nothing on this page'
                  : 'No projects yet'
            }
            description={
              isFiltered
                ? 'Try another search or clear the filters.'
                : page > 1
                  ? 'This page is past the end of the list.'
                  : 'Projects appear here once the government starts them.'
            }
            action={
              isFiltered || page > 1 ? (
                <Button variant="secondary" size="sm" onClick={clear}>
                  Show all projects
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <ul className="grid gap-6 md:grid-cols-2">
          {data.items.map((project) => (
            <li key={project.id} className="min-w-0">
              <ProjectCard project={project} />
            </li>
          ))}
        </ul>
      )}

      {data && data.items.length > 0 ? (
        <Pagination
          label="Project pages"
          page={page}
          total={data.total}
          limit={data.limit}
          onPageChange={(next) => {
            update({ page: next > 1 ? String(next) : '' });
            document.getElementById('projects')?.scrollIntoView?.();
          }}
        />
      ) : null}
    </section>
  );
}
