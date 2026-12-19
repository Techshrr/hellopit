import { describe, expect, it } from "vitest";
import { formatExactTimeInZoneCn, formatRelativeTimeCn } from "@/shared/copy/time";

describe("精确到分钟的相对时间与用户时区格式化单元测试", () => {
  const baseNow = new Date("2026-12-19T12:00:00.000Z");

  it("严格输出精确到分钟的简体中文相对时间，绝不使用模糊词", () => {
    expect(formatRelativeTimeCn(new Date(baseNow.getTime() - 25_000), baseNow)).toBe("刚刚");
    expect(formatRelativeTimeCn(new Date(baseNow.getTime() - 5 * 60_000), baseNow)).toBe("5 分钟前");
    expect(
      formatRelativeTimeCn(new Date(baseNow.getTime() - (2 * 60 + 35) * 60_000), baseNow)
    ).toBe("2 小时 35 分钟前");
    expect(
      formatRelativeTimeCn(new Date(baseNow.getTime() - 3 * 60 * 60_000), baseNow)
    ).toBe("3 小时前");
    expect(
      formatRelativeTimeCn(
        new Date(baseNow.getTime() - ((1 * 24 + 3) * 60 + 48) * 60_000),
        baseNow
      )
    ).toBe("1 天 3 小时 48 分钟前");
    expect(
      formatRelativeTimeCn(
        new Date(baseNow.getTime() - ((7 * 24 + 12) * 60 + 26) * 60_000),
        baseNow
      )
    ).toBe("7 天 12 小时 26 分钟前");
    expect(
      formatRelativeTimeCn(
        new Date(baseNow.getTime() - ((2 * 24 + 0) * 60 + 15) * 60_000),
        baseNow
      )
    ).toBe("2 天 0 小时 15 分钟前");
    expect(
      formatRelativeTimeCn(new Date(baseNow.getTime() - 2 * 24 * 60 * 60_000), baseNow)
    ).toBe("2 天前");

    const samples = [
      formatRelativeTimeCn(new Date(baseNow.getTime() - 25 * 60 * 60_000), baseNow),
      formatRelativeTimeCn(new Date(baseNow.getTime() - 75 * 60 * 60_000), baseNow),
    ];
    for (const s of samples) {
      expect(s).not.toContain("昨天");
      expect(s).not.toContain("前天");
      expect(s).not.toContain("几天前");
      expect(s).not.toContain("约");
    }
  });

  it("按用户时区输出精确绝对时间，非法时区安全回退 Asia/Shanghai", () => {
    const sample = "2026-12-19T00:15:30.000Z";
    expect(formatExactTimeInZoneCn(sample, "Asia/Shanghai")).toBe("2026-12-19 08:15:30");
    expect(formatExactTimeInZoneCn(sample, "UTC")).toBe("2026-12-19 00:15:30");
    expect(formatExactTimeInZoneCn(sample, "America/New_York")).toBe("2026-12-18 19:15:30");
    expect(formatExactTimeInZoneCn(sample, "Invalid/Zone")).toBe("2026-12-19 08:15:30");
  });
});
