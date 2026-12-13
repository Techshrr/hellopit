export const NOTIFICATION_MODULE = "notification" as const;

export {
  publishNotificationSignal,
  topicRepliesChannel,
  userNotificationChannel,
} from "./pubsub";
export { getNotificationDeps } from "./runtime";
export {
  getUnreadNotificationCount,
  handleReplyCreatedNotification,
  handleUpvoteNotification,
  listNotifications,
  markNotificationsRead,
  redactNotificationsForTarget,
  type NotificationDeps,
  type ReplyCreatedNotificationPayload,
  type UpvoteNotificationPayload,
} from "./service";
export type {
  NotificationStreamSignal,
  NotificationType,
  PublicNotificationItem,
} from "./types";
