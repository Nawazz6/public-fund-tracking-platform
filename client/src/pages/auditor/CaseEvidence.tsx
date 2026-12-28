import { useCallback } from 'react';
import { AuditTrailTimeline } from '@/components/shared/AuditTrailTimeline';
import { Detail } from '@/components/shared/Detail';
import { LoadError } from '@/components/shared/LoadError';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatCurrency, formatPercent } from '@/lib/format';
import { ProjectDocumentsPanel } from '@/pages/projects/ProjectDocumentsPanel';
import { ProjectFundReleasesPanel } from '@/pages/projects/ProjectFundReleasesPanel';
import { ProjectMilestonesPanel } from '@/pages/projects/ProjectMilestonesPanel';
import { auditTrailService } from '@/services/auditTrailService';
import { projectService } from '@/services/projectService';
import type { Project } from '@/types/project';

function AuditTrail({ project }: { project: Project }) {
  const load = useCallback(
    () =>
      auditTrailService.getProjectAuditTrail(project.id, { page: 1, page_size: 50, order: 'desc' }),
    [project.id],
  );
  const { data, error, reload } = useAsyncData(load, 'Failed to load blockchain audit trail.');
  return (
    <AuditTrailTimeline
      events={data?.items ?? []}
      currency={project.currency}
      loading={data === null && error === null}
      error={error}
      onRetry={() => void reload()}
    />
  );
}

const ignore = () => {};

/** Everything recorded about the project, read-only, so the Auditor never leaves the case. */
export function CaseEvidence({ projectId }: { projectId: string }) {
  const load = useCallback(() => projectService.get(projectId), [projectId]);
  const { data: project, error, reload } = useAsyncData(load, 'Failed to load project details.');

  if (error) {
    return (
      <Card>
        <LoadError message={error} onRetry={() => void reload()} />
      </Card>
    );
  }
  if (!project) return <Skeleton className="h-64" aria-label="Loading project evidence" />;

  return (
    <section aria-label="Project evidence" className="flex flex-col gap-4">
      <h2 className="text-lg font-medium">Project evidence</h2>
      <Card>
        <CardContent className="pt-5">
          <dl className="grid grid-cols-2 gap-4 tabular-nums lg:grid-cols-5">
            <Detail label="Total budget">
              {formatCurrency(project.total_budget, project.currency)}
            </Detail>
            <Detail label="Paid so far">
              {formatCurrency(project.approved_released_amount, project.currency)}
            </Detail>
            <Detail label="Budget used">{formatPercent(project.financial_utilization_pct)}</Detail>
            <Detail label="Physical progress">
              {formatPercent(project.physical_progress_pct)}
            </Detail>
            <Detail label="Milestones">
              {project.completed_milestone_count} of {project.milestone_count} completed
              {project.overdue_milestone_count > 0
                ? `, ${project.overdue_milestone_count} overdue`
                : ''}
            </Detail>
          </dl>
        </CardContent>
      </Card>
      <Tabs defaultValue="milestones">
        <div className="overflow-x-auto">
          <TabsList className="min-w-max">
            <TabsTrigger value="milestones">Milestones</TabsTrigger>
            <TabsTrigger value="releases">Fund releases</TabsTrigger>
            <TabsTrigger value="documents">Evidence files</TabsTrigger>
            <TabsTrigger value="audit-trail">Audit trail</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="milestones">
          <ProjectMilestonesPanel project={project} onProjectChanged={ignore} onFeedback={ignore} />
        </TabsContent>
        <TabsContent value="releases">
          <ProjectFundReleasesPanel
            project={project}
            onProjectChanged={ignore}
            onFeedback={ignore}
          />
        </TabsContent>
        <TabsContent value="documents">
          <ProjectDocumentsPanel project={project} readOnly />
        </TabsContent>
        <TabsContent value="audit-trail">
          <AuditTrail project={project} />
        </TabsContent>
      </Tabs>
    </section>
  );
}
