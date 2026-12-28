export type NotificationEventType =
  | 'FUND_SUBMITTED'
  | 'FUND_VERIFIED'
  | 'FUND_APPROVED'
  | 'FUND_REJECTED'
  | 'AI_FLAG'
  | 'ESCALATION'
  | 'AUDIT_FINDING'
  | 'MILESTONE_OVERDUE';

export interface AppNotification {
  id: string;
  event_type: NotificationEventType;
  title: string;
  message: string;
  link_url: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationListResponse {
  items: AppNotification[];
  total: number;
  unread_count: number;
  page: number;
  limit: number;
}
