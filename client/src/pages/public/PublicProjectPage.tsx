import { ArrowLeft } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Detail } from '@/components/shared/Detail';
import { LoadError } from '@/components/shared/LoadError';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatCurrency, formatDate } from '@/lib/format';
import { ProjectProgressHistory } from '@/pages/projects/ProjectProgressHistory';
import { projectStatusVariant } from '@/pages/projects/projectStatus';
import { MoneyBar, WorkBar } from '@/components/shared/ProgressBars';
import { formatPublicLocation } from '@/pages/public/publicLocation';
import { PublicTimeline } from '@/pages/public/PublicTimeline';
import { publicService } from '@/services/publicService';
import type { MilestoneStatus } from '@/types/milestone';

const MILESTONE_STATUS = {
  Active: { label: 'In progress', variant: 'neutral' },
  'Missed/Overdue': { label: 'Overdue', variant: 'warning' },
  Completed: { label: 'Completed', variant: 'success' },
} as const satisfies Record<MilestoneStatus, { label: string; variant: string }>;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-medium">
        {title}
      </h2>
      <Card>
        <CardContent className="pt-5">{children}</CardContent>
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
    return <p className="text-sm text-muted-foreground">No audit results have been published.</p>;
  }
  return (
    <ul className="flex flex-col divide-y divide-foreground/10">
      {data.map((item, index) => (
        <li key={index} className="flex flex-col gap-1.5 py-5 first:pt-0 last:pb-0">
          <h3 className="text-sm font-medium">{item.outcome}</h3>
          <p className="max-w-prose whitespace-pre-wrap break-words text-sm text-subtle">
            {item.summary}
          </p>
          <p className="text-xs text-muted-foreground">Audited on {formatDate(item.audited_at)}</p>
        </li>
      ))}
    </ul>
  );
}

/** One project as citizens see it. */
export function PublicProjectPage() {
  const { id = '' } = useParams();
  const load = useCallback(() => publicService.getProject(id), [id]);
  const { data: project, error, reload } = useAsyncData(load, 'This project could not be loaded.');

  return (
    <div className="flex flex-col gap-8 py-10">
      <Button variant="link" asChild className="self-start px-0">
        <Link to="/#projects">
          <ArrowLeft aria-hidden="true" />
          All projects
        </Link>
      </Button>

      {error ? (
        <Card>
          <LoadError message={error} onRetry={() => void reload()} />
        </Card>
      ) : !project ? (
        <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading project">
          <Skeleton className="h-16 max-w-md" />
          <Skeleton className="h-52" />
          <Skeleton className="h-52" />
        </div>
      ) : (
        <>
          <header className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Badge variant={projectStatusVariant(project.status)}>{project.status}</Badge>
              <span className="font-mono text-xs text-muted-foreground">
                {project.project_code}
              </span>
            </div>
            <h1 className="break-words text-3xl font-medium leading-tight tracking-[-0.02em]">
              {project.name}
            </h1>
            <p className="max-w-prose whitespace-pre-wrap break-words text-base leading-6 text-subtle">
              {project.description}
            </p>
          </header>

          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="flex min-w-0 flex-col gap-8">
              <Section id="money" title="Money and progress">
                <div className="flex flex-col gap-6">
                  <p className="flex flex-col gap-1">
                    <span className="break-words text-3xl font-medium tabular-nums">
                      {formatCurrency(project.released_amount, project.currency)}
                    </span>
                    <span className="text-sm tabular-nums text-subtle">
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
                {project.milestones.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No milestones have been set yet.</p>
                ) : (
                  <ul className="flex flex-col divide-y divide-foreground/10">
                    {project.milestones.map((milestone, index) => {
                      const status = MILESTONE_STATUS[milestone.status];
                      return (
                        <li
                          key={index}
                          className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="break-words text-sm font-medium">
                              {milestone.name}
                            </span>
                            <span className="text-sm text-muted-foreground">
                              Due {formatDate(milestone.due_date)}
                            </span>
                          </div>
                          <Badge variant={status.variant}>{status.label}</Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Section>

              <Section id="timeline" title="Timeline">
                <PublicTimeline key={project.id} projectId={project.id} />
              </Section>

              <Section id="audits" title="Audit results">
                <AuditResults projectId={project.id} />
              </Section>
            </div>

            <Card>
              <CardContent className="pt-5">
                <dl className="flex flex-col gap-4">
                  <Detail label="Category">{project.category}</Detail>
                  <Detail label="Region">{formatPublicLocation(project)}</Detail>
                  {project.site_address.trim() ? (
                    <Detail label="Site address">{project.site_address}</Detail>
                  ) : null}
                  <Detail label="Total budget">
                    {formatCurrency(project.total_budget, project.currency)}
                  </Detail>
                  <Detail label="Allocated so far">
                    {formatCurrency(project.allocated_budget, project.currency)}
                  </Detail>
                </dl>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
