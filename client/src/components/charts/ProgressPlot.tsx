import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import { dayTicks } from '@/components/charts/dayTicks';
import { formatDateTime, formatPercent } from '@/lib/format';
import type { ProgressPoint } from '@/types/project';

const HOUR_MS = 60 * 60 * 1000;
const TICK = { fill: 'rgb(var(--muted-foreground))', fontSize: 12 };
const MONEY = 'rgb(var(--chart-money))';
const WORK = 'rgb(var(--chart-work))';

type PlotPoint = ProgressPoint & { time: number };

function ChartTooltip({ active, payload }: Partial<TooltipContentProps<number, string>>) {
  const point = payload?.[0]?.payload as PlotPoint | undefined;
  if (!active || !point) return null;
  return (
    <div className="rounded-md border bg-card px-3 py-2 text-xs shadow-floating">
      <p className="text-muted-foreground">{formatDateTime(point.at)}</p>
      <dl className="mt-1.5 grid grid-cols-[auto_auto] gap-x-4 gap-y-1 tabular-nums">
        <dt>Money released</dt>
        <dd className="text-right font-medium">{formatPercent(point.financial_pct)}</dd>
        <dt>Work done</dt>
        <dd className="text-right font-medium">{formatPercent(point.physical_pct)}</dd>
      </dl>
    </div>
  );
}

export default function ProgressPlot({ points }: { points: ProgressPoint[] }) {
  const data: PlotPoint[] = points.map((point) => ({
    ...point,
    time: new Date(point.at).getTime(),
  }));
  const start = data[0].time;
  const end = data[data.length - 1].time;
  const isShort = end - start < 48 * HOUR_MS;
  const formatTick = (time: number) =>
    new Intl.DateTimeFormat(
      'en-US',
      isShort
        ? {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            // A few hours need minutes too, or the same hour would repeat
            minute: end - start < 6 * HOUR_MS ? '2-digit' : undefined,
          }
        : { month: 'short', day: 'numeric' },
    ).format(time);
  const top = Math.max(100, ...data.map((point) => Math.ceil(point.financial_pct)));

  // Steps, not slopes: both numbers change only when something is approved or recorded
  const line = {
    type: 'stepAfter',
    strokeWidth: 2,
    dot: false,
    activeDot: { r: 4, stroke: 'rgb(var(--card))', strokeWidth: 2 },
    isAnimationActive: false,
  } as const;
  return (
    <div className="h-60" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
          accessibilityLayer={false}
        >
          <CartesianGrid vertical={false} stroke="rgb(var(--foreground) / 0.08)" />
          <XAxis
            dataKey="time"
            type="number"
            domain={['dataMin', 'dataMax']}
            tickFormatter={formatTick}
            tick={TICK}
            tickLine={false}
            axisLine={{ stroke: 'rgb(var(--foreground) / 0.18)' }}
            ticks={isShort ? undefined : dayTicks(start, end)}
            tickCount={5}
            minTickGap={32}
          />
          <YAxis
            domain={[0, top]}
            ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(value: number) => `${value}%`}
            tick={TICK}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip
            content={<ChartTooltip />}
            cursor={{ stroke: 'rgb(var(--foreground) / 0.25)' }}
            isAnimationActive={false}
          />
          <Line {...line} dataKey="financial_pct" stroke={MONEY} />
          <Line {...line} dataKey="physical_pct" stroke={WORK} strokeDasharray="6 4" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
