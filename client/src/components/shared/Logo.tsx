import { cn } from '@/lib/utils';

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      {/* Same drawing as public/favicon.svg: a record with its money and work lines */}
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="7" className="fill-brand" />
        <g strokeWidth="3" strokeLinecap="round">
          <path d="M8.5 10h15" className="stroke-white" />
          <path d="M8.5 16h15" className="stroke-brand-money" />
          <path d="M8.5 22h8" className="stroke-brand-work" />
        </g>
      </svg>
      <span className="flex flex-col">
        <span className="text-lg font-semibold leading-5 text-foreground">OpenFlow</span>
        <span className="whitespace-nowrap text-xs leading-4 text-muted-foreground">
          - Public Fund Tracker
        </span>
      </span>
    </span>
  );
}
