import { describe, expect, it } from "vitest";
import {
  EMAIL_SCENARIO_ROUTES,
  EMAIL_TEMPLATE_IDS,
  getAllEmailTemplateDefinitions,
  getEmailTemplateDefinition,
  renderEmailTemplate,
  type EmailTemplateVariables,
} from "@/modules/notification";
import { buildRawMimeMessage } from "@/shared/adapters/mail";
import { sanitizeTokenUrlForLog } from "@/shared/ports/email-dispatch";

function buildVarsForTemplate(requiredVars: readonly string[]): EmailTemplateVariables {
  const vars: EmailTemplateVariables = {};
  for (const key of requiredVars) {
    if (key.toLowerCase().includes("url")) {
      vars[key] = `https://hellopit.example/action/${key}?token=secret_raw_token_123`;
    } else if (key.toLowerCase().includes("minutes") || key.toLowerCase().includes("count")) {
      vars[key] = 30;
    } else if (key === "floor") {
      vars[key] = 7;
    } else {
      vars[key] = `<script>alert("${key}")</script>_val`;
    }
  }
  return vars;
}

describe("V2-T07 集中 64 邮件模板、zh-CN 整封回退、XSS 转义与 SMTP MIME 安全测试", () => {
  it("应完整覆盖 65 项业务场景与 64 个唯一集中 templateId，并输出无未解析变量的双格式 zh-CN/en 邮件", () => {
    expect(EMAIL_TEMPLATE_IDS).toHaveLength(64);
    expect(new Set(EMAIL_TEMPLATE_IDS).size).toBe(64);
    expect(EMAIL_SCENARIO_ROUTES).toHaveLength(65);

    const routedIds = new Set(EMAIL_SCENARIO_ROUTES.map((r) => r.templateId));
    expect(routedIds.size).toBe(64);
    for (const id of EMAIL_TEMPLATE_IDS) {
      expect(routedIds.has(id)).toBe(true);
    }

    const defs = getAllEmailTemplateDefinitions();
    expect(defs).toHaveLength(64);

    for (const def of defs) {
      const vars = buildVarsForTemplate(def.requiredVars);
      const unsubUrl = "https://hellopit.example/email/unsubscribe?token=u123";

      for (const locale of ["zh-CN", "en"] as const) {
        const rendered = renderEmailTemplate({
          templateId: def.templateId,
          locale,
          timeZone: "Asia/Shanghai",
          appUrl: "https://hellopit.example",
          siteName: "HelloPit Custom",
          siteTagline: "独立品牌副标题",
          brandLogoUrl: "https://cdn.hellopit.example/brand/email-logo.webp",
          unsubscribeUrl: unsubUrl,
          variables: vars,
        });

        expect(rendered.effectiveLocale).toBe(locale);
        expect(rendered.fallbackUsed).toBe(false);
        expect(rendered.subject.length).toBeGreaterThan(3);
        expect(rendered.text.length).toBeGreaterThan(20);
        expect(rendered.text).not.toContain("undefined");
        expect(rendered.html).toContain(`lang="${locale}"`);
        expect(rendered.html).toContain("HelloPit Custom");
        expect(rendered.html).toContain("https://cdn.hellopit.example/brand/email-logo.webp");
        expect(rendered.text).not.toMatch(/\{\{[a-zA-Z0-9_]+\}\}/);
        expect(rendered.html).not.toContain("<script>");

        if (def.category === "mandatory") {
          expect(rendered.headers).toBeUndefined();
          expect(rendered.text).not.toContain("退订此类邮件");
          expect(rendered.text).not.toContain("Unsubscribe from this category");
        } else {
          expect(rendered.headers).toEqual({
            "List-Unsubscribe": `<${unsubUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          });
          expect(rendered.html).toContain(unsubUrl);
        }
      }
    }
  });

  it("目标语言 en 任一局部字段或模板缺失时，整封邮件必须全量回退至 zh-CN（绝不半中半英）", () => {
    const baseDef = getEmailTemplateDefinition("account.password_changed");
    const partialDef = {
      ...baseDef,
      en: {
        subject: "Only English Subject Without Body",
        // 刻意缺失 heading / bodyLines
      },
    };

    const rendered = renderEmailTemplate({
      templateId: "account.password_changed",
      locale: "en",
      timeZone: "America/New_York",
      appUrl: "https://hellopit.example",
      variables: {
        username: "alice",
        changedAtFormatted: "2026-12-14 02:00 UTC",
        settingsSecurityUrl: "https://hellopit.example/settings",
      },
      overrideDefinition: partialDef,
    });

    expect(rendered.effectiveLocale).toBe("zh-CN");
    expect(rendered.fallbackUsed).toBe(true);
    expect(rendered.subject).toBe("您的 HelloPit 账户密码已修改");
    expect(rendered.html).toContain('lang="zh-CN"');
    expect(rendered.html).not.toContain("Only English Subject");
    expect(rendered.text).toContain("账户密码变更安全通知");
    expect(rendered.text).toContain("HelloPit 技术社区与轻量交易市场");
  });

  it("buildRawMimeMessage 应构造合规 multipart/alternative MIME、遵循 998 字节折行并拦截 CRLF 注入", () => {
    const longLine = "中文超长内容验证_" + "A".repeat(4000);
    const { raw, messageId, ehloDomain } = buildRawMimeMessage(
      {
        from: "HelloPit <noreply@mail.hellopit.example>",
        date: new Date("2026-12-14T02:00:00.000Z"),
      },
      {
        to: "user@example.com",
        subject: "这是一封超长标题_" + "标题".repeat(60),
        text: `.\nLeading dot line\n${longLine}`,
        html: `<html><body><p>${longLine}</p></body></html>`,
        headers: {
          "List-Unsubscribe": "<https://hellopit.example/email/unsubscribe?token=abc>",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }
    );

    expect(ehloDomain).toBe("mail.hellopit.example");
    expect(messageId).toMatch(/^<[^@]+@mail\.hellopit\.example>$/);
    expect(raw).toContain("Date: Mon, 14 Dec 2026 02:00:00 GMT");
    expect(raw).toContain('Content-Type: multipart/alternative; boundary="----=_HelloPit_');
    expect(raw).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(raw).toContain("Content-Type: text/html; charset=UTF-8");
    expect(raw).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");

    // 校验每一物理传输行 <= 998 字节（RFC 5322 硬上限）
    const lines = raw.split("\r\n");
    for (const line of lines) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(998);
    }

    // 校验 Base64 正文可完整还原原始中文超长正文
    const b64Parts = raw.split("Content-Transfer-Encoding: base64\r\n\r\n");
    expect(b64Parts.length).toBe(3);
    const decodedText = Buffer.from(
      b64Parts[1]!.split("\r\n--")[0]!.replace(/\r\n/g, ""),
      "base64"
    ).toString("utf8");
    expect(decodedText).toContain(longLine);

    // 严格拒绝 CRLF 头部注入与保留头覆盖
    expect(() =>
      buildRawMimeMessage(
        { from: "noreply@hellopit.example" },
        {
          to: "victim@example.com\r\nBcc: attacker@evil.example",
          subject: "Hi",
          text: "Body",
        }
      )
    ).toThrow(/Unsafe header control characters/i);

    expect(() =>
      buildRawMimeMessage(
        { from: "noreply@hellopit.example" },
        {
          to: "victim@example.com",
          subject: "Hi\nX-Injected: 1",
          text: "Body",
        }
      )
    ).toThrow(/Unsafe header control characters/i);

    expect(() =>
      buildRawMimeMessage(
        { from: "noreply@hellopit.example" },
        {
          to: "victim@example.com",
          subject: "Hi",
          text: "Body",
          headers: { "X-Custom": "val\r\nEvil: 1" },
        }
      )
    ).toThrow(/Unsafe header control characters/i);

    expect(() =>
      buildRawMimeMessage(
        { from: "noreply@hellopit.example" },
        {
          to: "victim@example.com",
          subject: "Hi",
          text: "Body",
          headers: { From: "spoof@evil.example" },
        }
      )
    ).toThrow(/Cannot override reserved MIME header/i);
  });

  it("sanitizeTokenUrlForLog 应剥离敏感一次性 token query 参数", () => {
    expect(
      sanitizeTokenUrlForLog("https://hellopit.example/verify-email?token=supersecret123&foo=1")
    ).toBe("https://hellopit.example/verify-email?token=%5BREDACTED%5D&foo=1");
  });

  it("所有 64 封 zh-CN 邮件模板必须链接有效的 /legal/* 地址且不暴露英文内部枚举或术语", () => {
    const forbiddenLeaks = [
      "/legal/terms\"",
      "/legal/privacy\"",
      "/legal/terms ",
      "/legal/privacy ",
      "InProgress",
      "Completed",
      "Cancelled",
      "Expired",
      "Disputed",
      "Suspended",
      "Withdrawn",
      "Trade Topic",
      "Trust Level",
      "Owner",
      "Editor",
    ];
    for (const def of getAllEmailTemplateDefinitions()) {
      const cleanVars: EmailTemplateVariables = {};
      for (const key of def.requiredVars) {
        if (key.toLowerCase().includes("url")) {
          cleanVars[key] = `https://hellopit.example/action/${key}`;
        } else if (key.toLowerCase().includes("minutes") || key.toLowerCase().includes("count")) {
          cleanVars[key] = 30;
        } else if (key === "floor") {
          cleanVars[key] = 7;
        } else {
          cleanVars[key] = "示例文本";
        }
      }
      const rendered = renderEmailTemplate({
        templateId: def.templateId,
        locale: "zh-CN",
        timeZone: "Asia/Shanghai",
        appUrl: "https://hellopit.example",
        unsubscribeUrl: "https://hellopit.example/email/unsubscribe?token=u123",
        variables: cleanVars,
      });

      expect(rendered.text).toContain("https://hellopit.example/legal/terms-of-service");
      expect(rendered.text).toContain("https://hellopit.example/legal/privacy-policy");
      expect(rendered.html).toContain("https://hellopit.example/legal/terms-of-service");
      expect(rendered.html).toContain("https://hellopit.example/legal/privacy-policy");
      for (const leak of forbiddenLeaks) {
        expect(rendered.subject, `${def.templateId} subject leaked "${leak}"`).not.toContain(leak);
        expect(rendered.text, `${def.templateId} text leaked "${leak}"`).not.toContain(leak);
      }
      expect(rendered.subject).not.toMatch(/\bTL\b/);
      expect(rendered.text).not.toMatch(/\bTL\b/);
    }
  });
});
