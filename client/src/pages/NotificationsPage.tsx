import { AlertCircle, Bell, CheckCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EmptyState } from '@/components/shared/EmptyState';
import { NotificationContent } from '@/components/shared/NotificationContent';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useNotifications } from '@/hooks/useNotifications';
import { extractApiError } from '@/services/api';
import { notificationService } from '@/services/notificationService';
import type { NotificationListResponse } from '@/types/notification';

export function NotificationsPage() {
  const { unreadCount, syncUnreadCount, openNotification, markAllRead } = useNotifications();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<NotificationListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setError(null);
    try {
      const response = await notificationService.list(page);
      if (requestRef.current !== request) return;
      setData(response);
      syncUnreadCount(response.unread_count);
    } catch (err) {
      if (requestRef.current !== request) return;
      setError(extractApiError(err, 'Failed to load notifications.').message);
    }
  }, [page, syncUnreadCount]);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  // The bell poll (or its "Mark all as read") changed the count: refresh the list to match.
  const listedUnread = data?.unread_count;
  useEffect(() => {
    if (listedUnread !== undefined && unreadCount !== null && unreadCount !== listedUnread) {
      void load();
    }
  }, [unreadCount, listedUnread, load]);

  async function handleMarkAllRead() {
    setMarking(true);
    setError(null);
    try {
      await markAllRead();
    } catch (err) {
      setError(extractApiError(err, 'Failed to mark notifications as read.').message);
    } finally {
      setMarking(false);
    }
  }

  const pageCount = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Notifications"
        description="Approvals, rejections, flags, overdue milestones and escalations addressed to you."
        actions={
          <Button
            variant="secondary"
            onClick={() => void handleMarkAllRead()}
            disabled={marking || !unreadCount}
          >
            <CheckCheck aria-hidden="true" />
            Mark all as read
          </Button>
        }
      />

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger"
        >
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">{error}</span>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : null}

      {data === null && !error ? (
        <Card className="flex flex-col gap-4 p-5" aria-label="Loading notifications">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </Card>
      ) : null}

      {data?.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Bell}
            title="You have no notifications"
            description="Updates about your projects and fund releases will appear here."
          />
        </Card>
      ) : null}

      {data && data.items.length > 0 ? (
        <Card className="overflow-hidden">
          <ul className="divide-y">
            {data.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => openNotification(item)}
                  className="w-full px-5 py-4 transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <NotificationContent notification={item} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {data && pageCount > 1 ? (
        <nav aria-label="Notification pages" className="flex items-center justify-between gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
          >
            Previous
          </Button>
          <span className="text-sm tabular-nums text-muted-foreground">
            Page {page} of {pageCount}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= pageCount}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
