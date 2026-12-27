import { Minus, Plus } from 'lucide-react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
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

const PLAIN_DIGITS_REGEX = /^[0-9]+$/;
const INTEGRAL_FORMATTED_AMOUNT_REGEX =
  /^(?:(?:INR|USD)\s*)?[₹$]?\s*(\d{1,3}(?:,\d{2,3})*|\d+)(?:\.(0+))?$/i;

/**
 * Validate and normalize plain digit entry or pasted formatted integral amounts
 * (e.g. `1,000.00`, `₹10,00,000.00` -> `1000`, `1000000`).
 * Returns `null` for non-integral decimals or invalid characters so callers reject the change.
 */
function normalizeBudgetValue(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return '';

  if (PLAIN_DIGITS_REGEX.test(trimmed)) {
    return trimmed.replace(/^0+(?=\d)/, '');
  }

  const match = INTEGRAL_FORMATTED_AMOUNT_REGEX.exec(trimmed);
  if (!match) return null;

  const integralDigits = match[1].replace(/,/g, '');
  return integralDigits.replace(/^0+(?=\d)/, '');
}

/**
 * Digits-only (0-9) monetary input with keyboard and button +/- step adjusters.
 * Validates pasted decimal-formatted values before stripping separators so
 * integral amounts like `1,000.00` become `1000` and non-integral pastes are rejected.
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

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    if (disabled) return;
    const pasted = event.clipboardData.getData('text');
    const target = event.currentTarget;
    const start = target.selectionStart ?? value.length;
    const end = target.selectionEnd ?? value.length;
    const candidate = value.slice(0, start) + pasted + value.slice(end);
    const normalized = normalizeBudgetValue(candidate);
    event.preventDefault();
    if (normalized !== null) {
      onChange(normalized);
    }
  }

  function handleChange(raw: string) {
    const normalized = normalizeBudgetValue(raw);
    if (normalized !== null) {
      onChange(normalized);
    }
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
          onPaste={handlePaste}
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
