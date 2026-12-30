import { SegmentTrack, type TrackSegment } from '@/components/charts/SegmentTrack';
import { formatCurrency, formatPercent, toNumber } from '@/lib/format';
import type { ProjectCurrency } from '@/types/project';

interface BarRowProps {
  label: string;
  /** Written before the share, such as "₹49,000". */
  amount?: string;
  share: string;
  tone: 'money' | 'work';
  segments: TrackSegment[];
  /** Leaves out the color square, where the label sits right on its own bar. */
  plain?: boolean;
}

function BarRow({ label, amount, share, tone, segments, plain }: BarRowProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <span className="flex items-center gap-2 text-subtle">
          {plain ? null : (
            <span
              data-bar={tone}
              className="bar-tone size-3 shrink-0 rounded-[3px]"
              aria-hidden="true"
            />
          )}
          {label}
        </span>
        <span className="whitespace-nowrap tabular-nums">
          {amount ? (
            <>
              <span className="font-medium">{amount}</span>{' '}
              <span className="text-muted-foreground">({share})</span>
            </>
          ) : (
            <span className="font-medium">{share}</span>
          )}
        </span>
      </div>
      <SegmentTrack segments={segments} />
    </div>
  );
}

interface MoneyBarProps {
  /** Share of the budget that was released, from the Server. */
  percent: number;
  released: string;
  total: string;
  currency: ProjectCurrency;
  plain?: boolean;
}

/** How much of a project's budget was released. */
export function MoneyBar({ percent, released, total, currency, plain }: MoneyBarProps) {
  const amount = formatCurrency(released, currency);
  const left = Math.max(0, 100 - percent);
  return (
    <BarRow
      label="Money released"
      plain={plain}
      amount={amount}
      share={formatPercent(percent)}
      tone="money"
      segments={[
        {
          label: 'released',
          value: percent,
          tone: 'money',
          heading: `Released • ${formatPercent(percent)}`,
          detail: amount,
        },
        {
          label: 'left',
          value: left,
          tone: 'rest',
          heading: `Not released • ${formatPercent(left)}`,
          detail: formatCurrency(Math.max(0, toNumber(total) - toNumber(released)), currency),
        },
      ]}
    />
  );
}

/** How much of the work is done. Work has no cost of its own, so only the share is shown. */
export function WorkBar({ percent, plain }: { percent: number; plain?: boolean }) {
  const left = Math.max(0, 100 - percent);
  return (
    <BarRow
      label="Work done"
      plain={plain}
      share={formatPercent(percent)}
      tone="work"
      segments={[
        {
          label: 'done',
          value: percent,
          tone: 'work',
          heading: 'Work done',
          detail: formatPercent(percent),
        },
        {
          label: 'left',
          value: left,
          tone: 'rest',
          heading: 'Work left',
          detail: formatPercent(left),
        },
      ]}
    />
  );
}
