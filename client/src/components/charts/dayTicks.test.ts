import { expect, it } from 'vitest';
import { dayTicks } from '@/components/charts/dayTicks';

const dates = (from: Date, to: Date) =>
  dayTicks(from.getTime(), to.getTime()).map((time) => new Date(time).toDateString());

it('writes every date once', () => {
  expect(dates(new Date(2026, 11, 27, 13), new Date(2026, 11, 29, 17))).toEqual([
    'Sun Dec 27 2026',
    'Mon Dec 28 2026',
    'Tue Dec 29 2026',
  ]);
});

it('stays readable over a whole year', () => {
  const ticks = dates(new Date(2026, 0, 1, 9), new Date(2027, 0, 1, 9));
  expect(ticks.length).toBeLessThanOrEqual(7);
  expect(new Set(ticks).size).toBe(ticks.length);
});
