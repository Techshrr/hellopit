export type NotificationType =
  | "reply"
  | "mention"
  | "watch_reply"
  | "upvote_aggregate"
  | "system";

export interface PublicNotificationItem {
  id: number;
  publicId: string;
  type: NotificationType;
  actorDisplayName: string;
  actorUsername: string | null;
  topicPublicId: string | null;
  replyPublicId: string | null;
  floor: number | null;
  aggregateCount: number;
  title: string;
  excerpt: string;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationStreamSignal {
  kind: "notification" | "topic_reply";
  notificationId?: number;
  unreadCount?: number;
  topicPublicId?: string;
  replyPublicId?: string;
  floor?: number;
}
