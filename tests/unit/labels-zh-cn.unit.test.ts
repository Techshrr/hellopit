import { describe, expect, it } from "vitest";
import { CHINESE_COUNTRY_OPTIONS, CHINESE_TIMEZONE_OPTIONS, formatCountryNameCn, formatTimeZoneNameCn } from "@/shared/copy/locale-selectors";
import { formatRelativeTimeCn } from "@/shared/copy/time";
import { parseUserAgentSummary } from "@/shared/copy/user-agent";
import {
  formatAuditStateSummary,
  formatCompletionClaimStatus,
  formatCreditReason,
  formatCreditSource,
  formatMerchantOperatingStatus,
  formatModerationAction,
  formatModerationTargetType,
  formatReportCategory,
  formatTradeIntentDecisionReason,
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

  it("商家经营态、意向处理原因及审计状态变更摘要应完整中文映射，不暴露 pending_verification / ACCEPTED", () => {
    expect(formatMerchantOperatingStatus("pending_verification")).toBe("待认证");
    expect(formatMerchantOperatingStatus("verified")).toBe("已认证");
    expect(formatMerchantOperatingStatus("suspended")).toBe("已暂停");
    expect(formatTradeIntentDecisionReason("ACCEPTED")).toBe("对方已接受意向并建立交易记录");
    expect(formatAuditStateSummary('{"operatingStatus":"verified"}')).toBe("经营状态：已通过认证");
  });

  it("精确相对时间、中文时区与国家选择器及设备 UA 解析应返回自然简体中文", () => {
    const now = new Date("2026-12-16T12:00:00.000Z");
    expect(formatRelativeTimeCn(new Date("2026-12-16T11:59:30.000Z"), now)).toBe("刚刚");
    expect(formatRelativeTimeCn(new Date("2026-12-16T11:45:00.000Z"), now)).toBe("15 分钟前");
    expect(formatRelativeTimeCn(new Date("2026-12-16T09:30:00.000Z"), now)).toBe("2 小时 30 分钟前");
    expect(formatRelativeTimeCn(new Date("2026-12-14T09:30:00.000Z"), now)).toBe("2 天 2 小时 30 分钟前");

    expect(CHINESE_TIMEZONE_OPTIONS.length).toBeGreaterThanOrEqual(20);
    expect(CHINESE_COUNTRY_OPTIONS.length).toBeGreaterThanOrEqual(25);
    expect(formatTimeZoneNameCn("Asia/Shanghai")).toContain("北京");
    expect(formatCountryNameCn("JP")).toContain("日本");

    const macChrome = parseUserAgentSummary(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    );
    expect(macChrome.deviceLabel).toBe("桌面电脑");
    expect(macChrome.osLabel).toContain("macOS");
    expect(macChrome.browserLabel).toBe("Chrome 131");
    expect(macChrome.displayText).not.toContain("Mozilla");

    const iphoneSafari = parseUserAgentSummary(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
    );
    expect(iphoneSafari.deviceLabel).toBe("iPhone 手机");
    expect(iphoneSafari.browserLabel).toBe("Safari 18.1");
  });
});
