export type RealtimeEventKind =
  | "topic.created"
  | "topic.reply_created"
  | "topic.updated"
  | "topic.appended"
  | "topic.engagement_changed"
  | "topic.pin_changed"
  | "topic.moderated"
  | "engagement.credit_updated"
  | "merchant.updated"
  | "trade.intent_updated"
  | "trade.progress_created"
  | "trade.transaction_updated"
  | "trade.report_updated"
  | "trade.review_updated"
  | "admin.queue_updated"
  | "admin.update_run_changed"
  | "session.revoked"
  | "notification"
  | "topic_reply";

export interface RealtimeEvent {
  id: string;
  kind: RealtimeEventKind;
  scope: string;
  ts: number;
  payload: Record<string, unknown>;
}
