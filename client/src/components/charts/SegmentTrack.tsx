import * as Tooltip from '@radix-ui/react-tooltip';
import { useState } from 'react';
import { cn } from '@/lib/utils';

/** Colors live in `index.css` under "Progress bars". */
export type BarTone = 'money' | 'held' | 'work' | 'rest' | 'high' | 'medium' | 'low';

export interface TrackSegment {
  label: string;
  value: number;
  tone: BarTone;
  /** First line of the pop-up, for example "Released • 4.9%". */
  heading: string;
  /** Second, stronger line of the pop-up, for example "₹49,000". */
  detail: string;
}

interface SegmentTrackProps {
  segments: TrackSegment[];
  className?: string;
}

/**
 * The bar itself. Pointing at a part, or tapping it, opens a pop-up above that part.
 * The same numbers must be written next to the bar, so screen readers skip it.
 */
export function SegmentTrack({ segments, className }: SegmentTrackProps) {
  const [active, setActive] = useState<string | null>(null);
  const visible = segments.filter((segment) => segment.value > 0);
  const total = visible.reduce((sum, segment) => sum + segment.value, 0);
  const close = (label: string) => setActive((current) => (current === label ? null : current));

  if (total === 0) {
    return (
      <div className={cn('bar-tone h-3 rounded-full', className)} data-bar="rest" aria-hidden />
    );
  }
  return (
    <Tooltip.Provider>
      <div className={cn('flex h-3 gap-0.5', className)} aria-hidden="true">
        {visible.map((segment) => (
          <Tooltip.Root key={segment.label} open={active === segment.label}>
            <Tooltip.Trigger asChild>
              <span
                data-bar={segment.tone}
                className={cn(
                  'bar-tone relative h-full min-w-2.5 rounded-[2px] transition-opacity duration-200 first:rounded-l-full last:rounded-r-full',
                  // A taller, invisible area makes a thin bar easier to point at
                  'after:absolute after:-inset-x-px after:-inset-y-2',
                  active !== null && active !== segment.label && 'opacity-50',
                )}
                style={{ flexGrow: segment.value / total, flexBasis: 0 }}
                onPointerEnter={() => setActive(segment.label)}
                onPointerLeave={(event) => {
                  // A finger always "leaves" when it lifts, so a tap keeps the pop-up open
                  if (event.pointerType !== 'touch') close(segment.label);
                }}
              />
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="top"
                sideOffset={2}
                collisionPadding={8}
                data-bar={segment.tone}
                className="bar-tone bar-popup pointer-events-none z-50 rounded-md px-3 py-1.5 text-xs shadow-floating"
                onPointerDownOutside={() => close(segment.label)}
                onEscapeKeyDown={() => close(segment.label)}
              >
                <p>{segment.heading}</p>
                <p className="text-sm font-semibold tabular-nums">{segment.detail}</p>
                <Tooltip.Arrow className="bar-arrow" width={12} height={6} />
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        ))}
      </div>
    </Tooltip.Provider>
  );
}
