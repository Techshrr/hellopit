import { describe, expect, it } from "vitest";
import { V2_ERROR_CODES } from "@/shared/errors/v2-codes";
import {
  DEFAULT_LOCALE,
  formatCurrencyAmount,
  formatDateTimeInZone,
  isValidIanaTimeZone,
  isValidIso4217Currency,
  parseExactDecimalAmount,
  resolveLocaleOrDefault,
} from "@/shared/i18n/format";
import { SUPPORTED_LOCALES } from "@/shared/i18n/format";
import type { EmailDispatchPort } from "@/shared/ports/email-dispatch";

describe("V2-T01 shared i18n/time/currency/error foundations", () => {
  it("enforces zh-CN as default and sole fallback locale", () => {
    expect(DEFAULT_LOCALE).toBe("zh-CN");
    expect(SUPPORTED_LOCALES).toEqual(["zh-CN", "en"]);
    expect(resolveLocaleOrDefault(undefined)).toBe("zh-CN");
    expect(resolveLocaleOrDefault(null)).toBe("zh-CN");
    expect(resolveLocaleOrDefault("fr-FR")).toBe("zh-CN");
    expect(resolveLocaleOrDefault("zh-TW")).toBe("zh-CN");
    expect(resolveLocaleOrDefault("en")).toBe("en");
  });

  it("validates IANA time zones and formats UTC dates without server-timezone drift", () => {
    expect(isValidIanaTimeZone("UTC")).toBe(true);
    expect(isValidIanaTimeZone("Asia/Hong_Kong")).toBe(true);
    expect(isValidIanaTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(isValidIanaTimeZone("")).toBe(false);

    const formatted = formatDateTimeInZone("2026-12-14T00:30:00Z", {
      locale: "zh-CN",
      timeZone: "Asia/Hong_Kong",
    });
    expect(formatted).toContain("2026/12/14");
    expect(formatted).toContain("08:30");
  });

  it("validates ISO 4217 currency codes and exact decimal amounts", () => {
    expect(isValidIso4217Currency("USD")).toBe(true);
    expect(isValidIso4217Currency("cny")).toBe(true);
    expect(isValidIso4217Currency("CN")).toBe(false);
    expect(isValidIso4217Currency("ZZZ")).toBe(false);

    expect(parseExactDecimalAmount("00120.5000")).toBe("120.5");
    expect(parseExactDecimalAmount("0.00000001")).toBe("0.00000001");
    expect(() => parseExactDecimalAmount("-10")).toThrow();
    expect(() => parseExactDecimalAmount("12.123456789")).toThrow();

    const formattedUsd = formatCurrencyAmount("120.50", "USD", "en");
    expect(formattedUsd).toContain("120.5");
  });

  it("exposes standardized V2 error codes and EmailDispatchPort contract", async () => {
    expect(V2_ERROR_CODES.EMAIL_DOMAIN_NOT_ALLOWED).toBe("EMAIL_DOMAIN_NOT_ALLOWED");
    expect(V2_ERROR_CODES.ALLOWLIST_CANNOT_BE_EMPTIED).toBe("ALLOWLIST_CANNOT_BE_EMPTIED");
    expect(V2_ERROR_CODES.LAST_MERCHANT_OWNER_CANNOT_DELETE).toBe(
      "LAST_MERCHANT_OWNER_CANNOT_DELETE"
    );

    const fakePort: EmailDispatchPort = {
      async sendTemplatedEmailNow(input) {
        return { accepted: true, messageId: `msg-${input.idempotencyKey}` };
      },
    };
    const res = await fakePort.sendTemplatedEmailNow({
      eventType: "identity.email_verification.requested.v1",
      to: "demo@example.com",
      variables: { username: "alice" },
      idempotencyKey: "k1",
    });
    expect(res.accepted).toBe(true);
  });
});
