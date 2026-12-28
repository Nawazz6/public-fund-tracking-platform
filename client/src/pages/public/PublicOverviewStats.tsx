import type { ReactNode } from 'react';
import { LoadError } from '@/components/shared/LoadError';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency } from '@/lib/format';
import type { PublicOverview } from '@/types/public';

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-card p-5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="flex flex-col break-words text-2xl font-medium leading-8 tabular-nums">
        {children}
      </dd>
    </div>
  );
}

interface PublicOverviewStatsProps {
  overview: PublicOverview | null;
  error: string | null;
  onRetry: () => void;
}

/** Totals over every public project. Rupees and dollars are never added together. */
export function PublicOverviewStats({ overview, error, onRetry }: PublicOverviewStatsProps) {
  if (error) {
    return (
      <Card>
        <LoadError message={error} onRetry={onRetry} />
      </Card>
    );
  }
  if (!overview) return <Skeleton className="h-24" aria-label="Loading totals" />;
  if (overview.project_count === 0) return null;
  return (
    <dl
      aria-label="All public projects"
      className="grid gap-px overflow-hidden rounded-lg border bg-foreground/10 shadow-subtle sm:grid-cols-2 lg:grid-cols-4"
    >
      <Stat label="Projects">{overview.project_count}</Stat>
      <Stat label="Completed">{overview.completed_count}</Stat>
      <Stat label="Total budget">
        {overview.totals.map((row) => (
          <span key={row.currency}>{formatCurrency(row.total_budget, row.currency)}</span>
        ))}
      </Stat>
      <Stat label="Released so far">
        {overview.totals.map((row) => (
          <span key={row.currency}>{formatCurrency(row.released_amount, row.currency)}</span>
        ))}
      </Stat>
    </dl>
  );
}
