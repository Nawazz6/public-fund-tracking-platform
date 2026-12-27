import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { NotificationContext } from '@/contexts/notification-context';
import { notificationService } from '@/services/notificationService';
import type { AppNotification } from '@/types/notification';

export const UNREAD_POLL_INTERVAL_MS = 30_000;

/** Only follow in-app paths, never absolute or protocol-relative URLs. */
function isInternalPath(url: string | null): url is string {
  return url !== null && url.startsWith('/') && !url.startsWith('//');
}

/** Shares one unread count between the bell and the page; polls per TRD section 19.3. */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  // Bumped by every newer update so a slow, stale count response is discarded.
  const versionRef = useRef(0);

  const syncUnreadCount = useCallback((count: number) => {
    versionRef.current += 1;
    setUnreadCount(count);
  }, []);

  const refresh = useCallback(async () => {
    const version = ++versionRef.current;
    try {
      const count = await notificationService.unreadCount();
      if (versionRef.current === version) setUnreadCount(count);
    } catch {
      // Keep the last known count; the next poll retries.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [pathname, refresh]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (!document.hidden) void refresh();
    };
    const timer = window.setInterval(refreshIfVisible, UNREAD_POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      versionRef.current += 1;
    };
  }, [refresh]);

  const openNotification = useCallback(
    (notification: AppNotification) => {
      if (!notification.is_read) {
        void notificationService
          .markRead(notification.id)
          .catch(() => undefined)
          .then(refresh);
      }
      if (isInternalPath(notification.link_url)) navigate(notification.link_url);
    },
    [navigate, refresh],
  );

  const markAllRead = useCallback(async () => {
    await notificationService.markAllRead();
    syncUnreadCount(0);
  }, [syncUnreadCount]);

  const value = useMemo(
    () => ({ unreadCount, syncUnreadCount, openNotification, markAllRead }),
    [unreadCount, syncUnreadCount, openNotification, markAllRead],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}
