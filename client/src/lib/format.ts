import type { ProjectCurrency } from '@/types/project';

export function toNumber(value: string | number | null | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function normalizeCurrency(currency?: string | null): ProjectCurrency {
  return currency === 'USD' ? 'USD' : 'INR';
}

export function currencySymbol(currency?: string | null): string {
  return normalizeCurrency(currency) === 'USD' ? '$' : '₹';
}

export function formatCurrency(
  value: string | number | null | undefined,
  currency: string | null | undefined = 'INR',
): string {
  const num = toNumber(value);
  const code = normalizeCurrency(currency);
  const locale = code === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatProjectLocation(project: {
  city?: string;
  state?: string;
  region_district?: string;
}): string {
  const parts = [project.city?.trim(), project.state?.trim()].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  return project.region_district?.trim() || '—';
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  // Parse YYYY-MM-DD as local calendar date to avoid timezone off-by-one shifts.
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** "Just now", "5 min ago", "3 hr ago", then a plain date after 24 hours. */
export function formatRelativeTime(value: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hr ago`;
  return formatDate(value);
}

export function formatPercent(value: number | null | undefined): string {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return `${num % 1 === 0 ? num.toFixed(0) : num.toFixed(1)}%`;
}

export function truncateHex(value: string, head = 10, tail = 6): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
}
