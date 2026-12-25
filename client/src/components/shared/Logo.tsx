import { cn } from '@/lib/utils';

export function Logo({ className, showWordmark = true }: { className?: string; showWordmark?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 20 20" className="size-5 text-accent" fill="none" aria-hidden="true">
        <rect x="1.5" y="1.5" width="17" height="17" rx="4" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5.5 7h9M5.5 10h9M5.5 13h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {showWordmark ? (
        <span className="text-base font-medium leading-none text-foreground">Public Fund Tracker</span>
      ) : null}
    </span>
  );
}
