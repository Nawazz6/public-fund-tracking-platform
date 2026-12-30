const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAY_TICKS = 6;

/** The start, then midnights at an even step, so no date is written twice. */
export function dayTicks(start: number, end: number): number[] {
  const step = Math.ceil((end - start) / DAY_MS / MAX_DAY_TICKS);
  const ticks = [start];
  const day = new Date(start);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + step);
  while (day.getTime() <= end) {
    ticks.push(day.getTime());
    day.setDate(day.getDate() + step);
  }
  return ticks;
}
