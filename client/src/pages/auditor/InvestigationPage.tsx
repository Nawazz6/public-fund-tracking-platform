import { ArrowUpRight, Sparkles } from 'lucide-react';
import { useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AIDisclaimer } from '@/components/shared/AIDisclaimer';
import { Detail } from '@/components/shared/Detail';
import { LoadError } from '@/components/shared/LoadError';
import { PageHeader } from '@/components/shared/PageHeader';
import { RiskScoreRing } from '@/components/shared/RiskScoreRing';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatProjectLocation,
  truncateHex,
} from '@/lib/format';
import {
  FLAG_STATUS_VARIANT,
  highestSeverity,
  isActiveCase,
  SEVERITY,
  triggerLabel,
} from '@/pages/auditor/aiRisk';
import { CaseConclusion } from '@/pages/auditor/CaseConclusion';
import { CaseEvidence } from '@/pages/auditor/CaseEvidence';
import { aiRiskService } from '@/services/aiRiskService';

export function InvestigationPage() {
  const { flagId = '' } = useParams();
  const load = useCallback(async () => {
    const flag = await aiRiskService.getFlag(flagId);
    // Opening an active case starts its review
    return isActiveCase(flag.status) ? aiRiskService.startReview(flagId) : flag;
  }, [flagId]);
  const { data: flag, error, reload } = useAsyncData(load, 'Failed to load this AI risk flag.');

  if (error) {
    return (
      <Card>
        <LoadError
          message={error}
          onRetry={() => void reload()}
          action={
            <Button variant="ghost" size="sm" asChild>
              <Link to="/auditor/queue">Back to risk queue</Link>
            </Button>
          }
        />
      </Card>
    );
  }

  if (!flag) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading flag">
        <Skeleton className="h-14 w-72" />
        <Skeleton className="h-48" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const { project } = flag;
  const severity = highestSeverity(flag.contributing_factors);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={project.name}
        description={`${project.project_code} · ${project.category} · ${formatProjectLocation(project)}`}
        actions={
          <>
            <Button variant="secondary" size="sm" asChild>
              <Link to={`/projects/${project.id}/manage?tab=audit-trail`}>Audit trail</Link>
            </Button>
            <Button size="sm" asChild>
              <Link to={`/projects/${project.id}/manage`}>
                Open project
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
          </>
        }
      />

      <AIDisclaimer />

      <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card>
          <CardContent className="flex flex-col gap-6 pt-5">
            <div className="flex flex-col items-center gap-3">
              <RiskScoreRing score={flag.risk_score} severity={severity} />
              <div className="flex flex-wrap justify-center gap-2">
                <Badge variant="ai">
                  <Sparkles aria-hidden="true" />
                  AI flag
                </Badge>
                <Badge variant={SEVERITY[severity].variant}>{SEVERITY[severity].label} risk</Badge>
                <Badge variant={FLAG_STATUS_VARIANT[flag.status]}>{flag.status}</Badge>
              </div>
            </div>
            <dl className="flex flex-col gap-4 border-t pt-5">
              <Detail label="Flagged on">{formatDateTime(flag.created_at)}</Detail>
              <Detail label="Checked after">{triggerLabel(flag.trigger_event_type)}</Detail>
              <Detail label="Total budget">
                <span className="tabular-nums">
                  {formatCurrency(project.total_budget, project.currency)}
                </span>
              </Detail>
              <Detail label="Project dates">
                {formatDate(project.start_date)} to {formatDate(project.expected_end_date)}
              </Detail>
              {flag.on_chain_id !== null ? (
                <Detail label="Blockchain flag number">
                  <span className="tabular-nums">{flag.on_chain_id}</span>
                </Detail>
              ) : null}
              {flag.tx_hash ? (
                <Detail label="Blockchain transaction">
                  <span className="font-mono text-xs" title={flag.tx_hash}>
                    {truncateHex(flag.tx_hash)}
                  </span>
                </Detail>
              ) : null}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-medium">Why the AI flagged this project</h2>
            <p className="text-sm text-muted-foreground">
              Values are from the time of the check and may have changed since.
            </p>
          </CardHeader>
          <ul className="divide-y border-t">
            {flag.contributing_factors.map((factor) => (
              <li key={factor.capability} className="flex flex-col gap-2 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">{factor.name}</h3>
                  <Badge variant={SEVERITY[factor.severity].variant}>
                    {SEVERITY[factor.severity].label}
                  </Badge>
                </div>
                <p className="text-sm font-medium tabular-nums">{factor.metric_observed}</p>
                <p className="max-w-prose text-sm text-subtle">{factor.narrative}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {flag.escalations.length > 0 ? (
        <Card>
          <CardHeader>
            <h2 className="text-base font-medium">Concerns from the Government Admin</h2>
          </CardHeader>
          <ul className="divide-y border-t">
            {flag.escalations.map((escalation) => (
              <li key={escalation.id} className="flex flex-col gap-2 p-5">
                <p className="max-w-prose whitespace-pre-wrap break-words text-sm">
                  {escalation.reason}
                </p>
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {escalation.escalator.full_name}, {formatDateTime(escalation.created_at)}
                  <Badge variant={FLAG_STATUS_VARIANT[escalation.status]}>
                    {escalation.status}
                  </Badge>
                </p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <CaseEvidence projectId={project.id} />
      <CaseConclusion
        status={flag.status}
        finding={flag.finding}
        caseRef={{ flag_id: flag.id }}
        projectId={project.id}
        onCaseChanged={() => void reload({ silent: true })}
      />
    </div>
  );
}
