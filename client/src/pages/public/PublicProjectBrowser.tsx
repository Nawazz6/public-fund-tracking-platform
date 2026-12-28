import { Building2, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { Pagination } from '@/components/shared/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatCurrency } from '@/lib/format';
import { projectStatusVariant } from '@/pages/projects/projectStatus';
import { MoneyBar, WorkBar } from '@/components/shared/ProgressBars';
import { formatPublicLocation } from '@/pages/public/publicLocation';
import { publicService } from '@/services/publicService';
import {
  PUBLIC_PROJECT_STATUSES,
  type PublicProject,
  type PublicProjectFilters,
} from '@/types/public';

const ALL = 'ALL';
const SEARCH_DELAY_MS = 300;

interface FilterSelectProps {
  label: string;
  allLabel: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}

function FilterSelect({ label, allLabel, value, options, onChange }: FilterSelectProps) {
  // A bookmarked choice stays visible even when no project uses it any more
  const choices = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <Select value={value || ALL} onValueChange={(next) => onChange(next === ALL ? '' : next)}>
      <SelectTrigger aria-label={label} className="w-full sm:w-[170px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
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

function ProjectCard({ project }: { project: PublicProject }) {
  const navigate = useNavigate();
  return (
    <Card className="relative flex h-full flex-col gap-5 p-5 transition-colors focus-within:border-accent hover:border-accent/50">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">{project.category}</span>
          <Badge variant={projectStatusVariant(project.status)}>{project.status}</Badge>
        </div>
        <h3 className="break-words text-base font-medium">
          <Link
            to={`/projects/${project.id}`}
            className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {project.name}
          </Link>
        </h3>
        <p className="break-words text-sm text-subtle">{formatPublicLocation(project)}</p>
      </div>
      <p className="mt-auto flex flex-col">
        <span className="text-xl font-medium tabular-nums">
          {formatCurrency(project.released_amount, project.currency)}
        </span>
        <span className="text-sm tabular-nums text-muted-foreground">
          released of {formatCurrency(project.total_budget, project.currency)}
        </span>
      </p>
      {/* Above the card-wide link, so the bars can be pointed at. A click still opens the project. */}
      <div
        className="relative z-10 flex cursor-pointer flex-col gap-3"
        onClick={() => navigate(`/projects/${project.id}`)}
      >
        <MoneyBar
          percent={project.financial_utilization_pct}
          released={project.released_amount}
          total={project.total_budget}
          currency={project.currency}
        />
        <WorkBar percent={project.physical_progress_pct} />
      </div>
    </Card>
  );
}

interface PublicProjectBrowserProps {
  regions: readonly string[];
  categories: readonly string[];
}

/** Search and filters live in the address bar, so Back returns to the same results. */
export function PublicProjectBrowser({ regions, categories }: PublicProjectBrowserProps) {
  const [params, setParams] = useSearchParams();
  const search = params.get('search') ?? '';
  const region = params.get('region') ?? '';
  const category = params.get('category') ?? '';
  const status = PUBLIC_PROJECT_STATUSES.find((value) => value === params.get('status'));
  const requestedPage = Number(params.get('page'));
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [searchInput, setSearchInput] = useState(search);

  const update = useCallback(
    (changes: Record<string, string>, replace = false) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          // Any new filter starts again from the first page
          next.delete('page');
          for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace, preventScrollReset: true },
      );
    },
    [setParams],
  );

  // Follow the address bar (Back, Clear) without disturbing what is being typed
  useEffect(() => {
    setSearchInput((current) => (current.trim() === search ? current : search));
  }, [search]);

  useEffect(() => {
    if (searchInput.trim() === search) return;
    const timer = window.setTimeout(
      () => update({ search: searchInput.trim() }, true),
      SEARCH_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [searchInput, search, update]);

  const load = useCallback(() => {
    const filters: PublicProjectFilters = { page };
    if (search) filters.search = search;
    if (region) filters.region = region;
    if (category) filters.category = category;
    if (status) filters.status = status;
    return publicService.listProjects(filters);
  }, [page, search, region, category, status]);
  const { data, error, reload } = useAsyncData(load, 'Projects could not be loaded.');

  const isFiltered = Boolean(search || region || category || status);
  const clear = () => {
    setSearchInput('');
    update({ search: '', region: '', category: '', status: '' });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center" role="search">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchInput}
            maxLength={100}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by project name, code or place"
            aria-label="Search projects"
            className="pl-9"
          />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <FilterSelect
            label="Region"
            allLabel="All regions"
            value={region}
            options={regions}
            onChange={(value) => update({ region: value })}
          />
          <FilterSelect
            label="Category"
            allLabel="All categories"
            value={category}
            options={categories}
            onChange={(value) => update({ category: value })}
          />
          <FilterSelect
            label="Status"
            allLabel="All statuses"
            value={status ?? ''}
            options={PUBLIC_PROJECT_STATUSES}
            onChange={(value) => update({ status: value })}
          />
          {isFiltered ? (
            <Button variant="ghost" size="sm" onClick={clear}>
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      <p role="status" className="text-sm tabular-nums text-muted-foreground">
        {data
          ? `${data.total} ${data.total === 1 ? 'project' : 'projects'}`
          : error
            ? ''
            : 'Loading…'}
      </p>

      {error ? (
        <Card>
          <LoadError message={error} onRetry={() => void reload()} />
        </Card>
      ) : data === null ? (
        <div
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          aria-busy="true"
          aria-label="Loading projects"
        >
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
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
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
    </div>
  );
}
