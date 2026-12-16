import { describe, expect, it } from "vitest";
import {
  formatCompletionClaimStatus,
  formatCreditReason,
  formatCreditSource,
  formatModerationAction,
  formatModerationTargetType,
  formatReportCategory,
  formatUpdateCheckStatus,
  formatUpdateStepName,
  formatUpdateStepStatus,
} from "@/shared/copy/labels";

describe("全站简体中文枚举字典映射单元测试", () => {
  it("积分原因与来源应全部映射为简体中文文案，不暴露 daily_checkin / checkin", () => {
    expect(formatCreditReason("daily_checkin")).toBe("每日签到奖励");
    expect(formatCreditReason("upvote_received")).toBe("内容获赞奖励");
    expect(formatCreditReason("upvote_reversed")).toBe("取消赞同积分扣回");

    expect(formatCreditSource("checkin", "2026-12-16")).toBe("每日签到（2026-12-16）");
    expect(formatCreditSource("topic", "abc123")).toBe("帖子 #abc123");
    expect(formatCreditSource("reply", "def456")).toBe("回复 #def456");
    expect(formatCreditSource("account", "u001")).toBe("账户 #u001");
  });

  it("举报类别、目标对象类型、管理审计动作与交易声明状态应完整映射简体中文", () => {
    const categories = [
      "fraud",
      "false_info",
      "merchant_impersonation",
      "harassment",
      "identity_spoofing",
      "prohibited_item_or_service",
      "other_severe_violation",
    ];
    for (const c of categories) {
      expect(formatReportCategory(c)).not.toBe(c);
    }

    const targets = [
      "tab",
      "node",
      "topic",
      "reply",
      "account",
      "report",
      "config",
      "invite_code",
      "merchant",
      "merchant_application",
      "merchant_evidence",
      "email_allowlist",
      "legal_document",
      "jurisdiction",
      "privacy_request",
      "trade_transaction",
      "trade_review",
      "update_run",
    ];
    for (const t of targets) {
      expect(formatModerationTargetType(t)).not.toBe(t);
    }

    const actions = [
      "taxonomy_tab_create",
      "taxonomy_node_create",
      "branding_asset_updated",
      "email_allowlist_add",
      "jurisdiction_policy_upsert",
      "merchant_app_verified",
      "system_bootstrap_admin_created",
      "system_config_update",
      "system_update_apply_queued",
      "system_update_settings_change",
      "report_under_review",
      "report_resolved",
      "legal_purge_topic",
      "trade_transaction_governance_freeze_topic",
    ];
    for (const a of actions) {
      expect(formatModerationAction(a)).not.toBe(a);
    }

    for (const s of ["Pending", "Confirmed", "Withdrawn", "Rejected", "TimedOut"]) {
      expect(formatCompletionClaimStatus(s)).not.toBe(s);
    }
  });

  it("在线更新检查状态与步骤日志应全部映射为简体中文", () => {
    for (const s of ["ok", "up_to_date", "update_available", "not_configured", "skipped_backoff", "error"]) {
      expect(formatUpdateCheckStatus(s)).not.toBe(s);
    }
    for (const s of ["ok", "warn", "error"]) {
      expect(formatUpdateStepStatus(s)).not.toBe(s);
    }
    for (const step of [
      "queued_by_admin",
      "startup_recovery",
      "preflight_and_manifest_verified",
      "database_backup_completed",
      "upgrade_succeeded",
      "rollback_succeeded",
    ]) {
      expect(formatUpdateStepName(step)).not.toBe(step);
    }
  });
});
