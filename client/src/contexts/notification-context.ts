import { createContext } from 'react';
import type { AppNotification } from '@/types/notification';

export interface NotificationContextValue {
  /** `null` until the first count has loaded. */
  unreadCount: number | null;
  /** Sync the badge with a count returned alongside a freshly loaded list. */
  syncUnreadCount: (count: number) => void;
  /** Mark a notification read (without waiting) and go to the screen it links to. */
  openNotification: (notification: AppNotification) => void;
  /** Rejects when the Server call fails, so callers can show the error. */
  markAllRead: () => Promise<void>;
}

export const NotificationContext = createContext<NotificationContextValue | null>(null);
