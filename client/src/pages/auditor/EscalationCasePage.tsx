import { useCallback } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Detail } from '@/components/shared/Detail';
import { LoadError } from '@/components/shared/LoadError';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatDateTime, formatProjectLocation } from '@/lib/format';
import { FLAG_STATUS_VARIANT, isActiveCase } from '@/pages/auditor/aiRisk';
import { CaseConclusion } from '@/pages/auditor/CaseConclusion';
import { CaseEvidence } from '@/pages/auditor/CaseEvidence';
import { investigationService } from '@/services/investigationService';

/** Investigation of an escalation that is not part of an open AI flag. */
export function EscalationCasePage() {
  const { escalationId = '' } = useParams();
  const load = useCallback(async () => {
    const escalation = await investigationService.getEscalation(escalationId);
    return isActiveCase(escalation.status)
      ? investigationService.startEscalationReview(escalationId)
      : escalation;
  }, [escalationId]);
  const { data, error, reload } = useAsyncData(load, 'Failed to load this escalation.');

  if (error) {
    return (
      <Card>
        <LoadError
          message={error}
          onRetry={() => void reload()}
          action={
            <Button variant="ghost" size="sm" asChild>
              <Link to="/auditor/queue?tab=escalations">Back to risk queue</Link>
            </Button>
          }
        />
      </Card>
    );
  }
  if (!data) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading escalation">
        <Skeleton className="h-14 w-72" />
        <Skeleton className="h-40" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (isActiveCase(data.status) && data.flag && isActiveCase(data.flag.status)) {
    return <Navigate to={`/auditor/investigate/${data.flag.id}`} replace />;
  }

  const { project } = data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={project.name}
        description={`${project.project_code} · ${project.category} · ${formatProjectLocation(project)}`}
      />
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>Escalated by the Government Admin</CardTitle>
          <Badge variant={FLAG_STATUS_VARIANT[data.status]}>{data.status}</Badge>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <p className="max-w-prose whitespace-pre-wrap break-words text-sm">{data.reason}</p>
          <dl className="grid gap-4 border-t pt-5 sm:grid-cols-3">
            <Detail label="Sent by">{data.escalator.full_name}</Detail>
            <Detail label="Sent on">{formatDateTime(data.created_at)}</Detail>
            <Detail label="Related AI flag">
              {data.flag ? (
                <Link
                  to={`/auditor/investigate/${data.flag.id}`}
                  className="text-accent hover:underline"
                >
                  Score {data.flag.risk_score} ({data.flag.status})
                </Link>
              ) : (
                'None'
              )}
            </Detail>
          </dl>
        </CardContent>
      </Card>
      <CaseEvidence projectId={project.id} />
      <CaseConclusion
        status={data.status}
        finding={data.finding}
        caseRef={{ escalation_id: data.id }}
        projectId={project.id}
        onCaseChanged={() => void reload({ silent: true })}
      />
    </div>
  );
}
