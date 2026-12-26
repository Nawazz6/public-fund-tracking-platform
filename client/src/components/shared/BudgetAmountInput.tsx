import { Minus, Plus } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { currencySymbol } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { ProjectCurrency } from '@/types/project';

const ALLOWED_CONTROL_KEYS = new Set([
  'Backspace',
  'Delete',
  'Tab',
  'Enter',
  'Escape',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
]);

export interface BudgetAmountInputProps {
  id: string;
  value: string;
  onChange: (digitsOnly: string) => void;
  currency?: ProjectCurrency;
  step?: number;
  max?: number;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Digits-only (0-9) monetary input with keyboard and button +/- step adjusters.
 * Strips all non-digit characters on keydown, change, and paste.
 */
export function BudgetAmountInput({
  id,
  value,
  onChange,
  currency = 'INR',
  step = 1000,
  max,
  placeholder = 'e.g. 1000000',
  disabled = false,
  invalid = false,
  ariaLabel,
  className,
}: BudgetAmountInputProps) {
  const numericValue = value === '' ? 0 : Number(value);
  const symbol = currencySymbol(currency);
  const maxInt = typeof max === 'number' && Number.isFinite(max) ? Math.floor(max) : undefined;

  function adjustBy(delta: number) {
    if (disabled) return;
    let next = numericValue + delta;
    if (next < 0) next = 0;
    if (maxInt !== undefined && next > maxInt) next = maxInt;
    onChange(next === 0 ? '' : String(next));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      adjustBy(step);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      adjustBy(-step);
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (ALLOWED_CONTROL_KEYS.has(event.key)) {
      return;
    }
    if (!/^[0-9]$/.test(event.key)) {
      event.preventDefault();
    }
  }

  function handleChange(raw: string) {
    // Allow strictly ASCII digits 0-9 only; strip leading zeros when multi-digit.
    const digits = raw.replace(/\D/g, '');
    if (digits === '') {
      onChange('');
      return;
    }
    const normalized = digits.replace(/^0+(?=\d)/, '');
    onChange(normalized);
  }

  const canDecrease = !disabled && numericValue > 0;
  const canIncrease = !disabled && (maxInt === undefined || numericValue < maxInt);

  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <div className="relative flex-1">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 select-none text-sm font-medium text-muted-foreground"
        >
          {symbol}
        </span>
        <Input
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          value={value}
          onKeyDown={handleKeyDown}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-label={ariaLabel}
          className="pl-7 tabular-nums"
        />
      </div>

      <Button
        type="button"
        variant="secondary"
        size="icon"
        onClick={() => adjustBy(-step)}
        disabled={!canDecrease}
        aria-label={`Decrease amount by ${step.toLocaleString('en-US')}`}
        title={`Decrease by ${step.toLocaleString('en-US')}`}
      >
        <Minus className="size-4" aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="icon"
        onClick={() => adjustBy(step)}
        disabled={!canIncrease}
        aria-label={`Increase amount by ${step.toLocaleString('en-US')}`}
        title={`Increase by ${step.toLocaleString('en-US')}`}
      >
        <Plus className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
