import { ShieldCheck } from 'lucide-react';
import { useCallback } from 'react';
import { Link } from 'react-router-dom';
import { AIDisclaimer } from '@/components/shared/AIDisclaimer';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { RiskScoreRing } from '@/components/shared/RiskScoreRing';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatDate } from '@/lib/format';
import { highestSeverity } from '@/pages/auditor/aiRisk';
import { aiRiskService } from '@/services/aiRiskService';
import { FLAG_STATUSES } from '@/types/aiRisk';

interface ProjectRiskSummaryProps {
  projectId: string;
  /** Only the Auditor can open a flag. */
  canInvestigate: boolean;
}

/** AI flags of one project, for the Government Admin and the Auditor (FRD-DASH-003). */
export function ProjectRiskSummary({ projectId, canInvestigate }: ProjectRiskSummaryProps) {
  const load = useCallback(
    () => aiRiskService.listFlags({ page: 1, project_id: projectId, limit: 100 }),
    [projectId],
  );
  const { data, error, reload } = useAsyncData(load, 'AI risk results could not be loaded.');
  // The Server lists the highest score first
  const highest = data?.items[0];
  const latest = data?.items.reduce((a, b) => (b.created_at > a.created_at ? b : a), data.items[0]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI risk summary</CardTitle>
        <CardDescription>Every AI flag raised on this project, open or closed.</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <LoadError message={error} onRetry={() => void reload()} />
        ) : !data ? (
          <Skeleton className="h-32" />
        ) : !highest || !latest ? (
          <EmptyState icon={ShieldCheck} title="No AI flags on this project" className="py-6" />
        ) : (
          <div className="flex flex-col gap-5">
            <AIDisclaimer />
            <div className="flex flex-wrap items-center gap-6">
              <div className="flex flex-col items-center gap-2">
                <RiskScoreRing
                  score={highest.risk_score}
                  severity={highestSeverity(highest.contributing_factors)}
                  className="size-28"
                />
                <span className="text-xs text-muted-foreground">Highest score</span>
              </div>
              <dl className="grid min-w-[200px] flex-1 grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
                <dt className="font-medium">Total flags</dt>
                <dd className="text-right font-medium tabular-nums">{data.total}</dd>
                {FLAG_STATUSES.map((status) => (
                  <div key={status} className="contents">
                    <dt className="text-subtle">{status}</dt>
                    <dd className="text-right tabular-nums">
                      {data.items.filter((flag) => flag.status === status).length}
                    </dd>
                  </div>
                ))}
                <dt className="text-subtle">Latest score</dt>
                <dd className="text-right tabular-nums">
                  {latest.risk_score} on {formatDate(latest.created_at)}
                </dd>
              </dl>
            </div>
            {canInvestigate ? (
              <Button variant="secondary" size="sm" className="self-start" asChild>
                <Link to={`/auditor/investigate/${highest.id}`}>View highest flag</Link>
              </Button>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
