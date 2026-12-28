import {
  Banknote,
  CalendarX2,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  FileCheck2,
  Flag,
  ScanSearch,
  type LucideIcon,
} from 'lucide-react';
import { formatDateTime, formatRelativeTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { AppNotification, NotificationEventType } from '@/types/notification';

const EVENT_STYLES: Record<
  NotificationEventType,
  { label: string; icon: LucideIcon; tone: string }
> = {
  FUND_SUBMITTED: { label: 'Fund request', icon: Banknote, tone: 'bg-muted text-subtle' },
  FUND_VERIFIED: { label: 'Verification', icon: ClipboardCheck, tone: 'bg-muted text-subtle' },
  FUND_APPROVED: { label: 'Approval', icon: CircleCheck, tone: 'bg-success/10 text-success' },
  FUND_REJECTED: { label: 'Rejection', icon: CircleX, tone: 'bg-danger/10 text-danger' },
  AI_FLAG: { label: 'AI flag', icon: ScanSearch, tone: 'bg-ai/10 text-ai' },
  ESCALATION: { label: 'Escalation', icon: Flag, tone: 'bg-warning/10 text-warning' },
  AUDIT_FINDING: { label: 'Audit finding', icon: FileCheck2, tone: 'bg-accent/10 text-accent' },
  MILESTONE_OVERDUE: { label: 'Overdue', icon: CalendarX2, tone: 'bg-warning/10 text-warning' },
};

interface NotificationContentProps {
  notification: AppNotification;
  /** Limit the message to two lines, for the bell dropdown. */
  compact?: boolean;
}

/** Shared row layout for the bell dropdown and the notifications page. */
export function NotificationContent({ notification, compact = false }: NotificationContentProps) {
  const { label, icon: Icon, tone } = EVENT_STYLES[notification.event_type];
  const unread = !notification.is_read;

  return (
    <span className="flex w-full min-w-0 items-start gap-3 text-left">
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', tone)}>
        <Icon className="!size-4 !text-current" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('text-sm', unread ? 'font-medium' : 'text-subtle')}>
          {unread ? <span className="sr-only">Unread: </span> : null}
          {notification.title}
        </span>
        <span
          className={cn('break-words text-sm text-muted-foreground', compact && 'line-clamp-2')}
        >
          {notification.message}
        </span>
        <span className="text-xs text-muted-foreground">
          {label}
          {' · '}
          <time dateTime={notification.created_at} title={formatDateTime(notification.created_at)}>
            {formatRelativeTime(notification.created_at)}
          </time>
        </span>
      </span>
      <span
        aria-hidden="true"
        className={cn('mt-1.5 size-2 shrink-0 rounded-full', unread && 'bg-accent')}
      />
    </span>
  );
}
