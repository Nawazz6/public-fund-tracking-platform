import { ArrowLeft, Folder, MapPin, Navigation, type LucideIcon } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoadError } from '@/components/shared/LoadError';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatCurrency, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ProjectProgressHistory } from '@/pages/projects/ProjectProgressHistory';
import { MoneyBar, WorkBar } from '@/components/shared/ProgressBars';
import { formatPublicLocation } from '@/pages/public/publicLocation';
import { PublicTimeline } from '@/pages/public/PublicTimeline';
import { publicService } from '@/services/publicService';
import type { MilestoneStatus } from '@/types/milestone';
import type { PublicProjectDetail } from '@/types/public';

const MILESTONE_STATUS = {
  Active: { label: 'In progress', variant: 'neutral' },
  'Missed/Overdue': { label: 'Overdue', variant: 'warning' },
  Completed: { label: 'Completed', variant: 'success' },
} as const satisfies Record<MilestoneStatus, { label: string; variant: string }>;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="text-xl font-medium leading-7">
        {title}
      </h2>
      <Card>
        <CardContent className="p-5 sm:p-6">{children}</CardContent>
      </Card>
    </section>
  );
}

function AuditResults({ projectId }: { projectId: string }) {
  const load = useCallback(() => publicService.auditSummaries(projectId), [projectId]);
  const { data, error, reload } = useAsyncData(load, 'Audit results could not be loaded.');
  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton className="h-14" aria-label="Loading audit results" />;
  if (data.length === 0) {
    return <p className="text-base text-muted-foreground">No audit results have been published.</p>;
  }
  return (
    <ul className="flex flex-col divide-y divide-foreground/10">
      {data.map((item, index) => (
        <li key={index} className="flex flex-col gap-1.5 py-5 first:pt-0 last:pb-0">
          <h3 className="text-base font-medium">{item.outcome}</h3>
          <p className="max-w-prose whitespace-pre-wrap break-words text-base leading-6 text-subtle">
            {item.summary}
          </p>
          <p className="text-sm text-muted-foreground">Audited on {formatDate(item.audited_at)}</p>
        </li>
      ))}
    </ul>
  );
}

interface DetailRowProps {
  label: string;
  icon?: LucideIcon;
  /** Draws a line above, to start a new group. */
  divided?: boolean;
  children: ReactNode;
}

function DetailRow({ label, icon: Icon, divided, children }: DetailRowProps) {
  return (
    <div
      className={cn(
        'flex items-start justify-between gap-6 text-base',
        divided && 'mt-1 border-t pt-4',
      )}
    >
      <dt className="flex shrink-0 items-center gap-2 text-subtle">
        {Icon ? <Icon className="size-4" aria-hidden="true" /> : null}
        {label}
      </dt>
      <dd className="min-w-0 break-words text-right tabular-nums">{children}</dd>
    </div>
  );
}

function ProjectDetails({ project }: { project: PublicProjectDetail }) {
  return (
    <dl className="flex flex-col gap-3.5">
      <DetailRow label="Category" icon={Folder}>
        {project.category}
      </DetailRow>
      <DetailRow label="Region" icon={MapPin}>
        {formatPublicLocation(project)}
      </DetailRow>
      {project.site_address.trim() ? (
        <DetailRow label="Site address" icon={Navigation}>
          {project.site_address}
        </DetailRow>
      ) : null}
      <DetailRow label="Total budget" divided>
        {formatCurrency(project.total_budget, project.currency)}
      </DetailRow>
      <DetailRow label="Allocated so far">
        {formatCurrency(project.allocated_budget, project.currency)}
      </DetailRow>
    </dl>
  );
}

function Milestones({ milestones }: { milestones: PublicProjectDetail['milestones'] }) {
  if (milestones.length === 0) {
    return <p className="text-base text-muted-foreground">No milestones have been set yet.</p>;
  }
  return (
    <ul className="flex flex-col divide-y divide-foreground/10">
      {milestones.map((milestone, index) => {
        const status = MILESTONE_STATUS[milestone.status];
        return (
          <li
            key={index}
            className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <h3 className="break-words text-base font-medium">{milestone.name}</h3>
              <p className="text-sm text-subtle">Due {formatDate(milestone.due_date)}</p>
            </div>
            <Badge variant={status.variant}>{status.label}</Badge>
          </li>
        );
      })}
    </ul>
  );
}

function ProjectHeading({ project }: { project: PublicProjectDetail }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="rounded-full bg-brand-work/30 px-3 py-0.5 font-medium">
          {project.status}
        </span>
        <span>{project.project_code}</span>
        <span className="rounded-full border border-hero-foreground/40 px-3 py-0.5">
          {project.category}
        </span>
      </div>
      <h1 className="break-words font-sans text-3xl font-medium leading-tight tracking-[-0.01em]">
        {project.name}
      </h1>
      <p className="max-w-prose whitespace-pre-wrap break-words text-base leading-6">
        {project.description}
      </p>
    </div>
  );
}

/** One project as citizens see it. */
export function PublicProjectPage() {
  const { id = '' } = useParams();
  const load = useCallback(() => publicService.getProject(id), [id]);
  const { data: project, error, reload } = useAsyncData(load, 'This project could not be loaded.');

  return (
    <div className="flex flex-col gap-8 pb-16 sm:pb-20">
      <div className="edge-to-edge flex flex-col gap-1 pb-6 pt-2 text-hero-foreground [--edge:rgb(var(--hero))]">
        <Link
          to="/#projects"
          className="flex min-h-11 items-center gap-2 self-start rounded-sm text-base underline decoration-hero-foreground/50 underline-offset-4 hover:decoration-hero-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          All projects
        </Link>
        {project && !error ? (
          <ProjectHeading project={project} />
        ) : error ? null : (
          // As tall as a heading with a one-line description, so the page does not jump
          <div className="flex h-[104px] flex-col gap-2" aria-hidden="true">
            <Skeleton className="h-6 w-56 bg-hero-foreground/15" />
            <Skeleton className="h-9 w-72 max-w-full bg-hero-foreground/15" />
          </div>
        )}
      </div>

      {error ? (
        <Card>
          <LoadError message={error} onRetry={() => void reload()} />
        </Card>
      ) : !project ? (
        <div
          className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_368px]"
          aria-busy="true"
          aria-label="Loading project"
        >
          <Skeleton className="h-96" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <div className="grid items-start gap-8 sm:gap-10 lg:grid-cols-[minmax(0,1fr)_368px] lg:gap-6">
          <div className="flex min-w-0 flex-col gap-8 sm:gap-10">
            <Section id="money" title="Money and progress">
              <div className="flex flex-col gap-6">
                <p className="flex flex-col gap-1">
                  <span className="break-words text-4xl font-medium leading-tight tabular-nums">
                    {formatCurrency(project.released_amount, project.currency)}
                  </span>
                  <span className="text-base tabular-nums text-subtle">
                    released of {formatCurrency(project.total_budget, project.currency)} total
                    budget
                  </span>
                </p>
                <div className="grid gap-5 sm:grid-cols-2">
                  <MoneyBar
                    percent={project.financial_utilization_pct}
                    released={project.released_amount}
                    total={project.total_budget}
                    currency={project.currency}
                  />
                  <WorkBar percent={project.physical_progress_pct} />
                </div>
                <ProjectProgressHistory
                  projectId={project.id}
                  fetchHistory={publicService.progressHistory}
                />
              </div>
            </Section>

            <Section id="milestones" title="Milestones">
              <Milestones milestones={project.milestones} />
            </Section>

            <Section id="audits" title="Audit results">
              <AuditResults projectId={project.id} />
            </Section>
          </div>

          <div className="flex min-w-0 flex-col gap-8 sm:gap-10">
            <Section id="details" title="Project details">
              <ProjectDetails project={project} />
            </Section>

            <Section id="timeline" title="Timeline">
              <PublicTimeline key={project.id} projectId={project.id} />
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
