import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const probe = new Date(year, month, day);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function toIsoDate(year: number, month: number, day: number): string {
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function formatReadableDate(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return '';
  const shortMonth = MONTH_NAMES[parsed.month].slice(0, 3);
  return `${String(parsed.day).padStart(2, '0')} ${shortMonth} ${parsed.year}`;
}

function getTodayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

export interface DatePickerProps {
  id: string;
  value: string;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  minDate?: string;
  maxDate?: string;
  minYear?: number;
  maxYear?: number;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}

/**
 * Custom accessible calendar date picker with direct Month and Year dropdowns,
 * prev/next month navigation, Today/Clear actions, and full light/dark theming.
 */
export function DatePicker({
  id,
  value,
  onChange,
  placeholder = 'Select date',
  minDate,
  maxDate,
  minYear = 2020,
  maxYear = 2045,
  disabled = false,
  invalid = false,
  className,
}: DatePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const todayIso = getTodayIso();
  const initialRef = parseIsoDate(value) ?? parseIsoDate(minDate ?? '') ?? parseIsoDate(todayIso)!;

  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const [viewYear, setViewYear] = useState(initialRef.year);
  const [viewMonth, setViewMonth] = useState(initialRef.month);

  // Close the popover immediately if the control becomes disabled while open.
  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  const years = useMemo(() => {
    const start = Math.min(minYear, viewYear);
    const end = Math.max(maxYear, viewYear);
    const list: number[] = [];
    for (let y = start; y <= end; y += 1) {
      list.push(y);
    }
    return list;
  }, [minYear, maxYear, viewYear]);

  // Close popover on outside click or Escape.
  useEffect(() => {
    if (!open) return;

    function handleMouseDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  function toggleOpen() {
    if (disabled) return;
    if (!open) {
      const target =
        parseIsoDate(value) ?? parseIsoDate(minDate ?? '') ?? parseIsoDate(todayIso)!;
      setViewYear(target.year);
      setViewMonth(target.month);

      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect) {
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        setOpenUpward(spaceBelow < 340 && spaceAbove > spaceBelow);
        setAlignRight(window.innerWidth - rect.left < 304 && rect.right >= 304);
      }
    }
    setOpen((prev) => !prev);
  }

  const atMinBoundary = viewYear <= minYear && viewMonth === 0;
  const atMaxBoundary = viewYear >= maxYear && viewMonth === 11;

  function goPrevMonth() {
    if (disabled || atMinBoundary) return;
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function goNextMonth() {
    if (disabled || atMaxBoundary) return;
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function isDateDisabled(iso: string): boolean {
    if (minDate && iso < minDate) return true;
    if (maxDate && iso > maxDate) return true;
    return false;
  }

  function handleSelectDay(iso: string) {
    if (disabled || isDateDisabled(iso)) return;
    onChange(iso);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleSelectToday() {
    if (disabled) return;
    if (isDateDisabled(todayIso)) {
      const parsed = parseIsoDate(todayIso)!;
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
      return;
    }
    onChange(todayIso);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleClear() {
    if (disabled) return;
    onChange('');
    setOpen(false);
    triggerRef.current?.focus();
  }

  // Build 42-day grid (6 weeks) for stable popover height across all months.
  const calendarDays = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: { iso: string; day: number; inCurrentMonth: boolean }[] = [];

    // Leading days from previous month
    const prevMonth = viewMonth === 0 ? 11 : viewMonth - 1;
    const prevYear = viewMonth === 0 ? viewYear - 1 : viewYear;
    for (let i = firstWeekday - 1; i >= 0; i -= 1) {
      const d = daysInPrevMonth - i;
      cells.push({ iso: toIsoDate(prevYear, prevMonth, d), day: d, inCurrentMonth: false });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ iso: toIsoDate(viewYear, viewMonth, d), day: d, inCurrentMonth: true });
    }

    // Trailing days from next month to fill 42 cells
    const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
    const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;
    let nextDay = 1;
    while (cells.length < 42) {
      cells.push({
        iso: toIsoDate(nextYear, nextMonth, nextDay),
        day: nextDay,
        inCurrentMonth: false,
      });
      nextDay += 1;
    }

    return cells;
  }, [viewYear, viewMonth]);

  const formattedDisplay = formatReadableDate(value);

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={toggleOpen}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 text-left text-sm',
          'transition-[border-color,box-shadow]',
          'focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30',
          'disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-danger',
        )}
      >
        <span
          className={cn(
            'truncate tabular-nums',
            formattedDisplay ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {formattedDisplay || placeholder}
        </span>
        <Calendar className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>

      {open && !disabled ? (
        <div
          role="dialog"
          aria-label="Choose date"
          className={cn(
            'absolute z-50 w-[296px] rounded-xl border bg-card p-3 shadow-floating animate-popover-in',
            openUpward ? 'bottom-[calc(100%+6px)] origin-bottom' : 'top-[calc(100%+6px)] origin-top',
            alignRight ? 'right-0' : 'left-0',
          )}
        >
          {/* Header: Prev button + Direct Month & Year dropdowns + Next button */}
          <div className="mb-3 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={goPrevMonth}
              disabled={atMinBoundary}
              aria-label="Previous month"
              className="flex size-8 shrink-0 items-center justify-center rounded-md border border-input bg-card text-subtle transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>

            <div className="flex flex-1 items-center justify-center gap-1.5">
              <select
                aria-label="Select month"
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="h-8 flex-1 cursor-pointer rounded-md border border-input bg-card px-2 text-xs font-medium text-foreground focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
              >
                {MONTH_NAMES.map((monthName, idx) => (
                  <option key={monthName} value={idx}>
                    {monthName}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select year"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="h-8 w-[76px] cursor-pointer rounded-md border border-input bg-card px-2 text-xs font-medium tabular-nums text-foreground focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
              >
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={goNextMonth}
              disabled={atMaxBoundary}
              aria-label="Next month"
              className="flex size-8 shrink-0 items-center justify-center rounded-md border border-input bg-card text-subtle transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>

          {/* Weekday headers */}
          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-muted-foreground">
            {WEEKDAYS.map((wd) => (
              <span key={wd} className="flex h-7 items-center justify-center">
                {wd}
              </span>
            ))}
          </div>

          {/* 42-day grid */}
          <div className="grid grid-cols-7 gap-0.5">
            {calendarDays.map((cell) => {
              const isSelected = value === cell.iso;
              const isToday = todayIso === cell.iso;
              const cellDisabled = isDateDisabled(cell.iso);

              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={cellDisabled}
                  onClick={() => handleSelectDay(cell.iso)}
                  aria-label={formatReadableDate(cell.iso)}
                  aria-pressed={isSelected}
                  className={cn(
                    'flex h-8 w-full items-center justify-center rounded-md text-xs tabular-nums transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    cellDisabled && 'pointer-events-none opacity-30',
                    !cellDisabled &&
                      !isSelected &&
                      (cell.inCurrentMonth
                        ? 'text-foreground hover:bg-muted'
                        : 'text-muted-foreground/60 hover:bg-muted'),
                    isToday && !isSelected && 'border border-accent/60 font-medium text-accent',
                    isSelected && 'bg-primary font-medium text-primary-foreground',
                  )}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Footer actions */}
          <div className="mt-3 flex items-center justify-between border-t pt-2.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={handleSelectToday}
              disabled={isDateDisabled(todayIso)}
            >
              Today
            </Button>
            {value ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground"
                onClick={handleClear}
              >
                Clear
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground"
                onClick={() => setOpen(false)}
              >
                Close
              </Button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
