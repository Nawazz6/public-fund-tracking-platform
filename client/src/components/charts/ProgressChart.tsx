import { ChevronDown } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime, formatPercent } from '@/lib/format';
import type { ProgressPoint } from '@/types/project';

// The chart library is large, so it loads only where a chart is shown
const ProgressPlot = lazy(() => import('@/components/charts/ProgressPlot'));

const SERIES = [
  { key: 'financial_pct', label: 'Money released', swatch: 'border-[rgb(var(--chart-money))]' },
  {
    key: 'physical_pct',
    label: 'Work done',
    swatch: 'border-dashed border-[rgb(var(--chart-work))]',
  },
] as const;

/** Money released and work done over time, as shares of the budget and of the milestones. */
export function ProgressChart({ points }: { points: ProgressPoint[] }) {
  if (points.every((point) => point.financial_pct === 0 && point.physical_pct === 0)) {
    return (
      <p className="py-6 text-sm text-muted-foreground">
        The chart starts when money is released or work is recorded.
      </p>
    );
  }
  const latest = points[points.length - 1];
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {SERIES.map(({ key, label, swatch }) => (
          <li key={key} className="flex items-center gap-2">
            <span className={`w-5 border-t-2 ${swatch}`} aria-hidden="true" />
            <span className="text-subtle">{label}</span>
            <span className="font-medium tabular-nums">{formatPercent(latest[key])}</span>
          </li>
        ))}
      </ul>
      <Suspense fallback={<Skeleton className="h-60" />}>
        <ProgressPlot points={points} />
      </Suspense>
      <details className="group text-sm">
        <summary className="flex h-8 w-fit cursor-pointer list-none items-center gap-1.5 rounded-md border bg-card px-3 font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <ChevronDown
            className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
          <span className="group-open:hidden">Show these numbers as a table</span>
          <span className="hidden group-open:inline">Hide the table</span>
        </summary>
        <div
          className="mt-3 max-h-64 overflow-auto"
          tabIndex={0}
          role="group"
          aria-label="Chart data"
        >
          <table className="w-full text-left tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-4 font-medium">Date</th>
                <th className="py-1.5 pr-4 font-medium">Money released</th>
                <th className="py-1.5 font-medium">Work done</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point, index) => (
                <tr key={index} className="border-t">
                  <td className="py-1.5 pr-4">{formatDateTime(point.at)}</td>
                  <td className="py-1.5 pr-4">{formatPercent(point.financial_pct)}</td>
                  <td className="py-1.5">{formatPercent(point.physical_pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
