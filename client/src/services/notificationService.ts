import { apiClient } from '@/services/api';
import type { AppNotification, NotificationListResponse } from '@/types/notification';

export const NOTIFICATIONS_PAGE_SIZE = 20;

export const notificationService = {
  async list(page = 1): Promise<NotificationListResponse> {
    const { data } = await apiClient.get<NotificationListResponse>('/api/v1/notifications', {
      params: { page, limit: NOTIFICATIONS_PAGE_SIZE },
    });
    return data;
  },

  async unreadCount(): Promise<number> {
    const { data } = await apiClient.get<{ unread_count: number }>(
      '/api/v1/notifications/unread-count',
    );
    return data.unread_count;
  },

  async markRead(notificationId: string): Promise<AppNotification> {
    const { data } = await apiClient.patch<AppNotification>(
      `/api/v1/notifications/${notificationId}/read`,
    );
    return data;
  },

  async markAllRead(): Promise<void> {
    await apiClient.patch('/api/v1/notifications/read-all');
  },
};
