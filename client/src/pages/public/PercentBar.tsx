import { formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';

interface PercentBarProps {
  label: string;
  value: number;
  tone: 'money' | 'work';
}

/** A labelled percentage. The bar repeats the number, so screen readers skip it. */
export function PercentBar({ label, value, tone }: PercentBarProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-subtle">{label}</span>
        <span className="font-medium tabular-nums">{formatPercent(value)}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          className={cn('h-full rounded-full', tone === 'money' ? 'bg-accent' : 'bg-success')}
          style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
      </div>
    </div>
  );
}
