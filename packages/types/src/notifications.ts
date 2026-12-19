// In-app notifications.

// ─── Notifications ────────────────────────────────────────────────────────────

export type NotificationType = 'tip' | 'review' | 'contact' | 'system' | 'message';

export interface AppNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message?: string | null;
  href?: string | null;
  read: boolean;
  createdAt: string;
}
