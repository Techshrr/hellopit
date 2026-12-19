import { describe, expect, it } from "vitest";
import { sanitizePublicRulingReason } from "@/modules/moderation";
import {
  computeAntiFloodCooldownSeconds,
  DEFAULT_ANTI_FLOOD_POLICY,
  formatCooldownDurationCn,
  matchAntiFloodTriggerWord,
  normalizeAntiFloodText,
} from "@/shared/config/anti-flood";

describe("词级防灌水（Anti Flood）归一化与冷却计算单元测试", () => {
  it("归一化能够去除空白、零宽字符与常见中英文标点", () => {
    expect(normalizeAntiFloodText("  沙、发！！  ")).toBe("沙发");
    expect(normalizeAntiFloodText("6\u200B66...")).toBe("666");
    expect(normalizeAntiFloodText("已阅！")).toBe("已阅");
  });

  it("仅在整条回复归一化后完全命中时拦截，避免误伤正常讨论", () => {
    expect(matchAntiFloodTriggerWord("沙发", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)).toBe("沙发");
    expect(matchAntiFloodTriggerWord("前排！", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)).toBe("前排");
    expect(matchAntiFloodTriggerWord("顶~~~", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)).toBe("顶");
    expect(matchAntiFloodTriggerWord("666!!", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)).toBe("666");

    // 正常长句不应误伤
    expect(
      matchAntiFloodTriggerWord("这个置顶教程非常实用，感谢分享", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)
    ).toBeNull();
    expect(
      matchAntiFloodTriggerWord("我前排补充一个 Nginx 调优参数经验", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)
    ).toBeNull();
    // 简短但有实际交流价值的回复不应被误伤
    expect(
      matchAntiFloodTriggerWord("已复现，感谢", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)
    ).toBeNull();
    expect(
      matchAntiFloodTriggerWord("PR #42 已修", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)
    ).toBeNull();
    expect(
      matchAntiFloodTriggerWord("顶楼方案可行", DEFAULT_ANTI_FLOOD_POLICY.triggerWords)
    ).toBeNull();
  });

  it("24 小时内累犯冷却时间按倍数递增并受上限约束", () => {
    expect(computeAntiFloodCooldownSeconds(1, DEFAULT_ANTI_FLOOD_POLICY)).toBe(3600);
    expect(computeAntiFloodCooldownSeconds(2, DEFAULT_ANTI_FLOOD_POLICY)).toBe(7200);
    expect(computeAntiFloodCooldownSeconds(3, DEFAULT_ANTI_FLOOD_POLICY)).toBe(14_400);
    expect(computeAntiFloodCooldownSeconds(10, DEFAULT_ANTI_FLOOD_POLICY)).toBe(86_400);
  });

  it("冷却时长中文格式化自然准确", () => {
    expect(formatCooldownDurationCn(30)).toBe("30 秒");
    expect(formatCooldownDurationCn(3600)).toBe("1 小时");
    expect(formatCooldownDurationCn(5400)).toBe("1 小时 30 分钟");
    expect(formatCooldownDurationCn(120)).toBe("2 分钟");
  });
});

describe("公开处罚公示（/ruling）理由脱敏单元测试", () => {
  it("自动隐去邮箱、手机号、微信/TG/QQ 联系方式片段", () => {
    const raw =
      "违规引流：留下邮箱 user.demo@example.com，电话 13812345678，微信: my_wechat_01，TG @spam_channel";
    const sanitized = sanitizePublicRulingReason(raw);

    expect(sanitized).not.toContain("user.demo@example.com");
    expect(sanitized).not.toContain("13812345678");
    expect(sanitized).not.toContain("my_wechat_01");
    expect(sanitized).not.toContain("@spam_channel");
    expect(sanitized).toContain("[邮箱已脱敏]");
    expect(sanitized).toContain("[手机号已脱敏]");
    expect(sanitized).toContain("[联系方式已脱敏]");
  });

  it("空理由返回兜底说明，超长理由截断至 240 字符以内", () => {
    expect(sanitizePublicRulingReason("   ")).toBe("依据社区治理规范处置");
    const longReason = "违".repeat(400);
    const sanitized = sanitizePublicRulingReason(longReason);
    expect(sanitized.length).toBeLessThanOrEqual(240);
    expect(sanitized.endsWith("…")).toBe(true);
  });
});
