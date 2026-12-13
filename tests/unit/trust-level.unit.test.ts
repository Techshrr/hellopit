import { describe, expect, it } from "vitest";
import { computeTopicHotScore } from "@/modules/discussion";
import {
  evaluateTrustLevel,
  type TrustLevelPolicyConfig,
} from "@/modules/engagement";

const SAMPLE_TEST_POLICY: TrustLevelPolicyConfig = {
  levels: [
    { level: 1, minAccountAgeDays: 1, minActiveDays: 1, minCredit: 5, minContentCount: 1, maxViolations: 2 },
    { level: 3, minAccountAgeDays: 14, minActiveDays: 5, minCredit: 50, minContentCount: 8, maxViolations: 1 },
    { level: 5, minAccountAgeDays: 60, minActiveDays: 20, minCredit: 300, minContentCount: 30, maxViolations: 0 },
    { level: 7, minAccountAgeDays: 180, minActiveDays: 60, minCredit: 1000, minContentCount: 100, maxViolations: 0 },
  ],
};

describe("T14 TL0–TL7 规则评估纯函数与 Hot Score 单元测试", () => {
  it("应依据配置化阈值匹配最高信任等级，并拦截违规与短板指标", () => {
    expect(
      evaluateTrustLevel(
        { accountAgeDays: 0, activeDays: 1, totalCredit: 10, contentCount: 2, violationCount: 0 },
        SAMPLE_TEST_POLICY
      )
    ).toBe(0);

    expect(
      evaluateTrustLevel(
        { accountAgeDays: 20, activeDays: 6, totalCredit: 60, contentCount: 10, violationCount: 0 },
        SAMPLE_TEST_POLICY
      )
    ).toBe(3);

    // 即使 Credit 达标 TL7，因活跃天数不够且存在 1 次违规（maxViolations = 0 拒绝 TL5/TL7），只能停留在 TL3
    expect(
      evaluateTrustLevel(
        { accountAgeDays: 200, activeDays: 30, totalCredit: 1500, contentCount: 120, violationCount: 1 },
        SAMPLE_TEST_POLICY
      )
    ).toBe(3);

    expect(
      evaluateTrustLevel(
        { accountAgeDays: 200, activeDays: 70, totalCredit: 1500, contentCount: 120, violationCount: 0 },
        SAMPLE_TEST_POLICY
      )
    ).toBe(7);
  });

  it("Hot Score 应体现互动权重、时间衰减及下沉（isSunk）强降权且严格大于 0", () => {
    const created = new Date("2026-08-01T00:00:00.000Z");
    const oneHourLater = new Date("2026-08-01T01:00:00.000Z");
    const tenHoursLater = new Date("2026-08-01T10:00:00.000Z");

    const freshActive = computeTopicHotScore({
      replyCount: 5,
      upvoteCount: 4,
      createdAt: created,
      now: oneHourLater,
      isSunk: false,
    });
    const agedActive = computeTopicHotScore({
      replyCount: 5,
      upvoteCount: 4,
      createdAt: created,
      now: tenHoursLater,
      isSunk: false,
    });
    const sunkSameEngagement = computeTopicHotScore({
      replyCount: 5,
      upvoteCount: 4,
      createdAt: created,
      now: oneHourLater,
      isSunk: true,
    });

    expect(freshActive).toBeGreaterThan(agedActive);
    expect(sunkSameEngagement).toBeGreaterThan(0);
    expect(sunkSameEngagement).toBeLessThan(freshActive * 0.1);
  });
});
