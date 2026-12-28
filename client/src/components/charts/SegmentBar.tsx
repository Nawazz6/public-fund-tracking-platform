import { SegmentTrack, type BarTone } from '@/components/charts/SegmentTrack';
import { formatPercent } from '@/lib/format';

export interface Segment {
  label: string;
  value: number;
  /** The value as the reader sees it, such as "₹49,000". */
  display: string;
  tone: BarTone;
}

interface SegmentBarProps {
  segments: Segment[];
  /** The whole, shown at the end of the legend. */
  total?: { label: string; display: string };
}

/** Parts of one whole, with every amount and its share written below the bar. */
export function SegmentBar({ segments, total }: SegmentBarProps) {
  const sum = segments.reduce((result, segment) => result + segment.value, 0);
  const parts = segments.map((segment) => ({
    ...segment,
    share: formatPercent(sum > 0 ? (segment.value / sum) * 100 : 0),
  }));
  return (
    <div className="flex flex-col gap-3">
      <SegmentTrack
        className="h-4"
        segments={parts.map((part) => ({
          label: part.label,
          value: part.value,
          tone: part.tone,
          heading: `${part.label} • ${part.share}`,
          detail: part.display,
        }))}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3 text-sm">
        <dl className="flex flex-wrap gap-x-5 gap-y-2">
          {parts.map((part) => (
            <div key={part.label} className="flex items-center gap-2">
              <span
                data-bar={part.tone}
                className="bar-tone size-3 shrink-0 rounded-[3px]"
                aria-hidden="true"
              />
              <dt className="text-subtle">{part.label}</dt>
              <dd className="tabular-nums">
                <span className="font-medium">{part.display}</span>{' '}
                <span className="text-muted-foreground">({part.share})</span>
              </dd>
            </div>
          ))}
        </dl>
        {total ? (
          <p className="ml-auto rounded-full bg-muted px-3 py-1 text-xs tabular-nums text-subtle">
            {total.label}: <span className="font-medium text-foreground">{total.display}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
