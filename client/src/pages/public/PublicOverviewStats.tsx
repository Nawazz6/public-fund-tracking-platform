import type { ReactNode } from 'react';
import { LoadError } from '@/components/shared/LoadError';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCurrency } from '@/lib/format';
import type { PublicOverview } from '@/types/public';

function Stat({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-4 px-3 py-3 sm:flex-col-reverse sm:justify-end sm:gap-1 sm:px-4 sm:py-1 sm:text-center">
      <dt className="flex flex-wrap items-baseline gap-x-3 sm:justify-center text-base text-subtle">
        {label}
        {note ? <span className="text-sm text-muted-foreground">{note}</span> : null}
      </dt>
      <dd className="flex max-w-full flex-col break-words text-right text-2xl font-medium leading-9 sm:text-center sm:text-3xl tabular-nums">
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
  if (!overview) {
    return (
      <Card className="p-6">
        <Skeleton className="h-[60px]" aria-label="Loading totals" />
      </Card>
    );
  }
  if (overview.project_count === 0) return null;
  const active = overview.project_count - overview.completed_count;
  return (
    <Card className="shadow-floating">
      <dl
        aria-label="All public projects"
        className="grid divide-y px-2 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:py-5"
      >
        <Stat label="Total budget">
          {overview.totals.map((row) => (
            <span key={row.currency}>{formatCurrency(row.total_budget, row.currency)}</span>
          ))}
        </Stat>
        <Stat label="Money released">
          {overview.totals.map((row) => (
            <span key={row.currency}>{formatCurrency(row.released_amount, row.currency)}</span>
          ))}
        </Stat>
        <Stat
          label="Public projects"
          note={`${active} active • ${overview.completed_count} completed`}
        >
          {overview.project_count}
        </Stat>
      </dl>
    </Card>
  );
}
