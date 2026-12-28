import type { LucideIcon } from 'lucide-react';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { PageHeader } from '@/components/shared/PageHeader';
import { MoneyBar, WorkBar } from '@/components/shared/ProgressBars';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatCurrency, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { fundReleaseStatusVariant } from '@/pages/releases/fundReleaseStatus';
import type { DashboardMilestone, DashboardProject, DashboardRelease } from '@/types/dashboard';

interface DashboardFrameProps<T> {
  title: string;
  description: string;
  actions?: ReactNode;
  /** Must keep the same identity between renders. */
  load: () => Promise<T>;
  children: (data: T) => ReactNode;
}

/** Page title plus the loading and error states every dashboard shares. */
export function DashboardFrame<T>({
  title,
  description,
  actions,
  load,
  children,
}: DashboardFrameProps<T>) {
  const { data, error, reload } = useAsyncData(load, 'The dashboard could not be loaded.');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} description={description} actions={actions} />
      {error ? (
        <Card>
          <LoadError message={error} onRetry={() => void reload()} />
        </Card>
      ) : data === null ? (
        <div className="flex flex-col gap-6" role="status" aria-label="Loading dashboard">
          <Skeleton className="h-24" />
          <Skeleton className="h-52" />
          <Skeleton className="h-72" />
        </div>
      ) : (
        <div className="flex animate-fade-in flex-col gap-6">{children(data)}</div>
      )}
    </div>
  );
}

export interface StatItem {
  label: string;
  value: ReactNode;
  /** Where to act on this number: a page, or `#id` of a section below. */
  to?: string;
  /** Colors the number while it needs attention. */
  tone?: 'warning' | 'danger';
}

/** Two per row on phones. An odd last box then takes the whole row. */
const LAST_BOX: Record<number, string> = {
  3: 'last:col-span-2 sm:last:col-span-1',
  5: 'last:col-span-2 lg:last:col-span-1',
};

const STAT_COLUMNS: Record<number, string> = {
  3: 'sm:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
};

export function StatGrid({ label, items }: { label: string; items: StatItem[] }) {
  return (
    <ul
      aria-label={label}
      className={cn(
        'grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-foreground/10 shadow-subtle',
        STAT_COLUMNS[items.length],
      )}
    >
      {items.map((item) => {
        const content = (
          <>
            <span className="text-sm text-muted-foreground">{item.label}</span>
            <span
              className={cn(
                'text-2xl font-medium leading-8 tabular-nums',
                item.tone === 'warning' && 'text-warning',
                item.tone === 'danger' && 'text-danger',
              )}
            >
              {item.value}
            </span>
          </>
        );
        const box = 'flex h-full flex-col gap-1 p-5';
        const link = cn(
          box,
          'transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        );
        return (
          <li key={item.label} className={cn('bg-card', LAST_BOX[items.length])}>
            {item.to?.startsWith('#') ? (
              <a href={item.to} className={link}>
                {content}
              </a>
            ) : item.to ? (
              <Link to={item.to} className={link}>
                {content}
              </Link>
            ) : (
              <div className={box}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface SectionProps {
  id?: string;
  title: string;
  description?: string;
  link?: { to: string; label: string };
  children: ReactNode;
}

export function Section({ id, title, description, link, children }: SectionProps) {
  return (
    <Card id={id} className="flex min-w-0 scroll-mt-20 flex-col overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-b px-5 py-4">
        <div className="flex flex-col gap-0.5">
          <CardTitle>{title}</CardTitle>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {link ? (
          <Link
            to={link.to}
            className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {link.label}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      {children}
    </Card>
  );
}

interface RowListProps<T> {
  items: T[];
  empty: { icon: LucideIcon; title: string; description?: string };
  children: (item: T) => ReactNode;
}

export function RowList<T extends { id: string }>({ items, empty, children }: RowListProps<T>) {
  if (items.length === 0) return <EmptyState {...empty} className="py-10" />;
  return (
    <ul className="divide-y">
      {items.map((item) => (
        <li
          key={item.id}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5"
        >
          {children(item)}
        </li>
      ))}
    </ul>
  );
}

interface RowTextProps {
  to: string;
  title: string;
  children: ReactNode;
}

/** The left side of a row: a linked name with one line of detail. */
export function RowText({ to, title, children }: RowTextProps) {
  return (
    <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
      <Link
        to={to}
        className="w-fit max-w-full break-words rounded-sm text-sm font-medium transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {title}
      </Link>
      <p className="break-words text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

function dueText(days: number): string {
  if (days > 0) return `${days} ${days === 1 ? 'day' : 'days'} late`;
  if (days === 0) return 'Due today';
  return days === -1 ? 'Due tomorrow' : `Due in ${-days} days`;
}

export function MilestoneRow({ milestone }: { milestone: DashboardMilestone }) {
  const isLate = milestone.status === 'Missed/Overdue';
  return (
    <>
      <RowText
        to={`/projects/${milestone.project_id}/manage?tab=milestones`}
        title={milestone.name}
      >
        {milestone.project_name} · due {formatDate(milestone.due_date)}
      </RowText>
      <Badge variant={isLate ? 'warning' : 'neutral'}>{dueText(milestone.days_overdue)}</Badge>
    </>
  );
}

interface ReleaseRowProps {
  release: DashboardRelease;
  showContractor?: boolean;
  /** Replaces the status badge with a way to act. */
  action?: { to: string; label: string };
}

export function ReleaseRow({ release, showContractor = false, action }: ReleaseRowProps) {
  const target = `/projects/${release.project_id}/manage?tab=finances`;
  return (
    <>
      <RowText to={target} title={release.project_name}>
        {release.milestone_name}
        {showContractor ? ` · ${release.contractor_name}` : ''} · {formatDate(release.created_at)}
      </RowText>
      <span className="text-sm font-medium tabular-nums">
        {formatCurrency(release.requested_amount, release.currency)}
      </span>
      {action ? (
        <Button variant="secondary" size="sm" asChild>
          <Link to={action.to} aria-label={`${action.label}: ${release.milestone_name}`}>
            {action.label}
          </Link>
        </Button>
      ) : (
        <Badge variant={fundReleaseStatusVariant(release.status)}>{release.status}</Badge>
      )}
    </>
  );
}

/** Both percentages of a project, always in the same order and colors. */
export function MoneyAndWork({ project }: { project: DashboardProject }) {
  return (
    <div className="flex w-full min-w-[240px] flex-col gap-3">
      <MoneyBar
        percent={project.financial_utilization_pct}
        released={project.released_amount}
        total={project.total_budget}
        currency={project.currency}
      />
      <WorkBar percent={project.physical_progress_pct} />
    </div>
  );
}
