import { SegmentBar, type Segment } from '@/components/charts/SegmentBar';
import { formatCurrency, toNumber } from '@/lib/format';
import type { ProjectCurrency } from '@/types/project';

interface BudgetBarProps {
  currency: ProjectCurrency;
  total: string;
  allocated: string;
  released: string;
}

/** Splits a budget into released, allocated but still held, and not allocated. */
export function BudgetBar({ currency, total, allocated, released }: BudgetBarProps) {
  const releasedAmount = toNumber(released);
  const held = Math.max(0, toNumber(allocated) - releasedAmount);
  const unallocated = Math.max(0, toNumber(total) - Math.max(toNumber(allocated), releasedAmount));
  const part = (label: string, value: number, tone: Segment['tone']): Segment => ({
    label,
    value,
    display: formatCurrency(value, currency),
    tone,
  });
  return (
    <SegmentBar
      segments={[
        part('Released', releasedAmount, 'money'),
        part('Allocated, not released', held, 'held'),
        part('Not allocated', unallocated, 'rest'),
      ]}
      total={{ label: 'Total budget', display: formatCurrency(total, currency) }}
    />
  );
}
