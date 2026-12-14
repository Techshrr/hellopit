import { describe, expect, it } from "vitest";
import {
  buildPublicLocaleVaryHeader,
  detectSuggestedLocaleFromAcceptLanguage,
  negotiateRequestLocale,
  t,
  validateI18nCatalogs,
} from "@/shared/i18n";

describe("V2-T02 centralized i18n engine & fallback guards", () => {
  it("validates actual zh-CN base catalog and optional en catalog with zero errors", () => {
    const res = validateI18nCatalogs();
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.totalBaseKeys).toBeGreaterThan(20);
  });

  it("falls back strictly to zh-CN when en translation is missing or empty, never exposing raw keys", () => {
    // "auth.logoutButton" 在 en 中有定义
    expect(t("en", "auth.logoutButton")).toBe("Log Out");
    expect(t("zh-CN", "auth.logoutButton")).toBe("退出登录");

    // "sidebar.hotTopicsEmpty" 在 en 中特意省略以验证缺失唯一回退 zh-CN
    expect(t("en", "sidebar.hotTopicsEmpty")).toBe("Topic 讨论流将在核心讨论切片上线后展示");
    expect(t("en", "sidebar.hotTopicsEmpty")).not.toContain("sidebar.hotTopicsEmpty");
    expect(t(undefined, "nav.allTabs")).toBe("全部");
  });

  it("rejects empty zh-CN entries, ghost keys in en, and placeholder mismatches", () => {
    const emptyBase = validateI18nCatalogs({ k1: "" }, { k1: "Hello" });
    expect(emptyBase.valid).toBe(false);

    const ghostKey = validateI18nCatalogs({ k1: "你好" }, { k1: "Hello", ghost: "Extra" });
    expect(ghostKey.valid).toBe(false);
    expect(ghostKey.errors.some((e) => e.includes("ghost"))).toBe(true);

    const mismatch = validateI18nCatalogs(
      { greet: "等级 TL{trustLevel}" },
      { greet: "Trust Level {level}" }
    );
    expect(mismatch.valid).toBe(false);
    expect(mismatch.errors[0]).toContain("占位符不一致");
  });

  it("negotiates locale in strict order: account > cookie > zh-CN, never overwritten by Accept-Language", () => {
    expect(negotiateRequestLocale({})).toBe("zh-CN");
    expect(negotiateRequestLocale({ cookieLocale: "en" })).toBe("en");
    expect(negotiateRequestLocale({ accountLocale: "zh-CN", cookieLocale: "en" })).toBe("zh-CN");
    expect(negotiateRequestLocale({ accountLocale: "en", cookieLocale: "zh-CN" })).toBe("en");

    expect(detectSuggestedLocaleFromAcceptLanguage("en-US,en;q=0.9", "zh-CN")).toBe("en");
    expect(detectSuggestedLocaleFromAcceptLanguage("en-US", "en")).toBeNull();
    expect(buildPublicLocaleVaryHeader("RSC")).toContain("Cookie");
  });
});
