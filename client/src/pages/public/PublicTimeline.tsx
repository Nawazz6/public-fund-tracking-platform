import { CheckCircle2, Flag, Landmark, ShieldCheck, Wallet, type LucideIcon } from 'lucide-react';
import { useCallback, useState } from 'react';
import { EmptyState } from '@/components/shared/EmptyState';
import { LoadError } from '@/components/shared/LoadError';
import { Pagination } from '@/components/shared/Pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { useAsyncData } from '@/hooks/useAsyncData';
import { formatCurrency, formatDate } from '@/lib/format';
import { publicService } from '@/services/publicService';
import type { PublicEventType, PublicTimelineEvent } from '@/types/public';

const EVENTS: Record<PublicEventType, { label: string; icon: LucideIcon }> = {
  ProjectCreated: { label: 'Project created', icon: Landmark },
  BudgetAllocated: { label: 'Budget allocated', icon: Wallet },
  FundReleaseApproved: { label: 'Fund release approved', icon: CheckCircle2 },
  AuditFindingRecorded: { label: 'Audit result', icon: ShieldCheck },
  ProjectCompleted: { label: 'Project completed', icon: Flag },
};

function describe(event: PublicTimelineEvent, currency: string): string {
  const amount = formatCurrency(event.amount, currency);
  switch (event.event_type) {
    case 'ProjectCreated':
      return `Total budget set at ${amount}.`;
    case 'BudgetAllocated':
      return `${amount} set aside for this project.`;
    case 'FundReleaseApproved':
      return event.milestone_name
        ? `${amount} released for ${event.milestone_name}.`
        : `${amount} released.`;
    case 'AuditFindingRecorded':
      return `${event.outcome}.`;
    case 'ProjectCompleted':
      return `Finished with ${amount} released in total.`;
  }
}

/** Approved, public events of one project from the blockchain records, newest first. */
export function PublicTimeline({ projectId }: { projectId: string }) {
  const [page, setPage] = useState(1);
  const load = useCallback(() => publicService.timeline(projectId, page), [projectId, page]);
  const { data, error, reload } = useAsyncData(load, 'The timeline could not be loaded.');

  if (error) return <LoadError message={error} onRetry={() => void reload()} />;
  if (!data) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading timeline">
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  if (data.items.length === 0) {
    return (
      <EmptyState
        title="No events yet"
        description="Budget and payment events appear here once they are recorded on the blockchain."
      />
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col">
        {data.items.map((event, index) => {
          const { label, icon: Icon } = EVENTS[event.event_type];
          return (
            <li key={`${event.block_number}-${index}`} className="group flex gap-3">
              <div className="flex flex-col items-center" aria-hidden="true">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-card">
                  <Icon className="size-4 text-accent" />
                </span>
                <span className="w-px flex-1 bg-foreground/10 group-last:hidden" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 pb-6 pt-1.5 group-last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <h3 className="text-base font-medium">{label}</h3>
                  <time
                    dateTime={event.occurred_at}
                    className="text-sm tabular-nums text-muted-foreground"
                  >
                    {formatDate(event.occurred_at)}
                  </time>
                </div>
                <p className="break-words text-base tabular-nums text-subtle">
                  {describe(event, data.currency)}
                </p>
                <p className="text-sm tabular-nums text-muted-foreground">
                  Recorded on the blockchain, block {event.block_number}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      <Pagination
        label="Timeline pages"
        page={page}
        total={data.total}
        limit={data.limit}
        onPageChange={setPage}
      />
    </div>
  );
}
