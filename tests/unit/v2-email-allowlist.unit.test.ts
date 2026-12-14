import { describe, expect, it } from "vitest";
import {
  matchDomainAgainstAllowlistRules,
  normalizeEmailDomainForAllowlist,
} from "@/modules/identity";

describe("V2-T03 中央邮箱域名白名单标准化与精确匹配单元测试", () => {
  it("应正确执行大小写统一、单尾根点清理与 IDNA Punycode 转换", () => {
    expect(normalizeEmailDomainForAllowlist("  Alice@Example.COM  ", { expectEmailAddress: true })).toEqual({
      normalizedDomain: "example.com",
      emailLower: "alice@example.com",
    });

    expect(normalizeEmailDomainForAllowlist("Bob@EXAMPLE.COM.", { expectEmailAddress: true })).toEqual({
      normalizedDomain: "example.com",
      emailLower: "bob@example.com",
    });

    expect(normalizeEmailDomainForAllowlist("u@bücher.example", { expectEmailAddress: true })).toEqual({
      normalizedDomain: "xn--bcher-kva.example",
      emailLower: "u@xn--bcher-kva.example",
    });

    expect(normalizeEmailDomainForAllowlist("BÜCHER.EXAMPLE.", { expectEmailAddress: false })).toEqual({
      normalizedDomain: "xn--bcher-kva.example",
      emailLower: undefined,
    });
  });

  it("应严格拒绝多尾点、首点、空标签、多 @、IP 字面量及 CRLF/控制字符注入", () => {
    const invalidInputs = [
      "",
      "   ",
      "user@example.com..",
      "user@.example.com",
      "user@sub..example.com",
      "user@a@example.com",
      "@example.com",
      "user@",
      "user@127.0.0.1",
      "user@[127.0.0.1]",
      "user@[::1]",
      "user@::1",
      "user@localhost",
      "user@example.123",
      "user@example.com\r\nBcc: evil@evil.com",
      "user@example.com\n",
      "user@exa mple.com",
    ];

    for (const raw of invalidInputs) {
      expect(normalizeEmailDomainForAllowlist(raw, { expectEmailAddress: true })).toBeNull();
    }
  });

  it("应严格禁止子串包含与默认子域名继承，仅在 allowSubdomains=true 时匹配子域", () => {
    const rules = [
      { normalizedDomain: "example.com", allowSubdomains: false },
      { normalizedDomain: "corp.example", allowSubdomains: true },
    ];

    // 精确匹配通过
    expect(matchDomainAgainstAllowlistRules("example.com", rules)).toEqual({
      matched: true,
      ruleDomain: "example.com",
    });
    expect(matchDomainAgainstAllowlistRules("corp.example", rules)).toEqual({
      matched: true,
      ruleDomain: "corp.example",
    });

    // 显式 allowSubdomains=true 允许子域
    expect(matchDomainAgainstAllowlistRules("mail.corp.example", rules)).toEqual({
      matched: true,
      ruleDomain: "corp.example",
    });

    // 默认禁止子域名继承
    expect(matchDomainAgainstAllowlistRules("sub.example.com", rules)).toEqual({
      matched: false,
    });

    // 严格反子串包含（notexample.com / example.com.attacker.invalid / mycorp.example）
    expect(matchDomainAgainstAllowlistRules("notexample.com", rules)).toEqual({
      matched: false,
    });
    expect(matchDomainAgainstAllowlistRules("example.com.attacker.invalid", rules)).toEqual({
      matched: false,
    });
    expect(matchDomainAgainstAllowlistRules("mycorp.example", rules)).toEqual({
      matched: false,
    });
  });
});
