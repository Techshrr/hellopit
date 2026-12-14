export const NOTIFICATION_MODULE = "notification" as const;

export {
  createNotificationEmailDispatchPort,
  deliverOutboxEmailJob,
  hashEmailForDeliveryAudit,
  isKnownOutboxEmailEventType,
  maskEmailForDeliveryAudit,
  type NotificationEmailDispatchDeps,
  type OutboxEmailJobPayload,
} from "./email-dispatch-service";
export {
  EMAIL_SCENARIO_ROUTES,
  EMAIL_TEMPLATE_IDS,
  escapeHtml,
  getAllEmailTemplateDefinitions,
  getEmailTemplateDefinition,
  renderEmailTemplate,
  type EmailCategory,
  type EmailDeliveryPath,
  type EmailScenarioRouteMeta,
  type EmailTemplateDefinition,
  type EmailTemplateId,
  type EmailTemplateVariables,
  type LocalizedEmailTemplateSpec,
  type RenderEmailTemplateInput,
  type RenderedEmailContent,
} from "./email-templates";
export {
  applyUnsubscribeToken,
  clearEmailSuppression,
  getOrCreateEmailPreferences,
  inspectUnsubscribeTokenReadOnly,
  isEmailSuppressed,
  issueUnsubscribeToken,
  NotificationError,
  OPTIONAL_EMAIL_CATEGORIES,
  updateEmailPreferences,
  upsertEmailSuppression,
  type EmailPreferencesView,
  type OptionalEmailCategory,
  type UnsubscribeScope,
  type UnsubscribeSource,
} from "./email-preferences-service";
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
