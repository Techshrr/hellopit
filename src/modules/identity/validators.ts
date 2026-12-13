import { z } from "zod";
import { IdentityError } from "./errors";

export const USERNAME_REGEX = /^[A-Za-z0-9_]{3,20}$/;

const emailSchema = z.string().trim().email().max(254);

/**
 * 校验用户名：3–20 位 ASCII 字母、数字或下划线（ADR-0005 / V1 初始基线）。
 */
export function isValidUsername(raw: string): boolean {
  return USERNAME_REGEX.test(raw);
}

export function assertValidUsername(raw: string): { username: string; usernameLower: string } {
  const trimmed = raw.trim();
  if (!isValidUsername(trimmed)) {
    throw new IdentityError(
      "INVALID_USERNAME",
      400,
      "用户名需为 3–20 位 ASCII 字母、数字或下划线"
    );
  }
  return {
    username: trimmed,
    usernameLower: trimmed.toLowerCase(),
  };
}

export function normalizeAndValidateEmail(raw: string): { email: string; emailLower: string } {
  const parsed = emailSchema.safeParse(raw);
  if (!parsed.success) {
    throw new IdentityError("INVALID_EMAIL", 400, "请输入有效的邮箱地址");
  }
  const email = parsed.data;
  return {
    email,
    emailLower: email.toLowerCase(),
  };
}

export function assertValidPassword(raw: string): string {
  if (typeof raw !== "string" || raw.length < 8 || raw.length > 128) {
    throw new IdentityError("INVALID_PASSWORD", 400, "密码长度需在 8 到 128 个字符之间");
  }
  return raw;
}
