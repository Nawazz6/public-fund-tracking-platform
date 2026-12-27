import { Bell } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { NotificationContent } from '@/components/shared/NotificationContent';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { useNotifications } from '@/hooks/useNotifications';
import { extractApiError } from '@/services/api';
import { notificationService } from '@/services/notificationService';
import type { AppNotification } from '@/types/notification';

export function NotificationBell() {
  const navigate = useNavigate();
  const { unreadCount, syncUnreadCount, openNotification, markAllRead } = useNotifications();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const unread = unreadCount ?? 0;

  async function load() {
    const request = ++requestRef.current;
    setError(null);
    try {
      const response = await notificationService.list();
      if (requestRef.current !== request) return;
      setItems(response.items);
      syncUnreadCount(response.unread_count);
    } catch (err) {
      if (requestRef.current !== request) return;
      setError(extractApiError(err, 'Failed to load notifications.').message);
    }
  }

  async function handleMarkAllRead() {
    try {
      await markAllRead();
      requestRef.current += 1;
      setItems((prev) => prev?.map((item) => ({ ...item, is_read: true })) ?? null);
    } catch (err) {
      setError(extractApiError(err, 'Failed to mark notifications as read.').message);
    }
  }

  return (
    <DropdownMenu onOpenChange={(open) => open && void load()}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell aria-hidden="true" />
          {unread > 0 ? (
            <span
              aria-hidden="true"
              className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-medium leading-none tabular-nums text-danger-foreground"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(24rem,calc(100vw-2rem))]">
        <DropdownMenuLabel className="text-sm font-medium text-foreground">
          Notifications
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="max-h-[min(26rem,60vh)] overflow-y-auto">
          {error ? (
            <p role="alert" className="px-2 py-3 text-sm text-danger">
              {error}
            </p>
          ) : null}
          {items === null && !error ? (
            <div className="flex flex-col gap-3 p-2" aria-label="Loading notifications">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : null}
          {items?.length === 0 ? (
            <p className="px-2 py-8 text-center text-sm text-muted-foreground">
              You have no notifications.
            </p>
          ) : null}
          {items?.map((item) => (
            <DropdownMenuItem
              key={item.id}
              className="h-auto cursor-pointer py-2.5"
              onSelect={() => openNotification(item)}
            >
              <NotificationContent notification={item} compact />
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator />
        {unread > 0 ? (
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              void handleMarkAllRead();
            }}
          >
            Mark all as read
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => navigate('/notifications')}>
          View all notifications
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
