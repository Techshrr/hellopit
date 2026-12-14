import net from "node:net";
import { domainToASCII } from "node:url";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type Redis from "ioredis";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import { IdentityError } from "./errors";
import {
  accounts,
  emailDomainAllowlist,
  emailDomainAllowlistAudits,
} from "./schema";

const REDIS_ALLOWLIST_VERSION_KEY = "hellopit:email_allowlist:ver";
const PROCESS_CACHE_TTL_MS = 2_000;
const MAX_DOMAIN_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const CONTROL_OR_SPACE_REGEX = /[\u0000-\u0020\u007f]/;
const ASCII_DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export interface NormalizedEmailDomainResult {
  normalizedDomain: string;
  emailLower?: string;
}

export interface EmailAllowlistRule {
  id: number;
  normalizedDomain: string;
  isEnabled: boolean;
  allowSubdomains: boolean;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmailAllowlistAuditItem {
  publicId: string;
  action: string;
  normalizedDomain: string;
  actorLabel: string;
  source: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  reason: string;
  createdAt: string;
}

export type EmailAllowanceDecision =
  | {
      allowed: true;
      status: "ALLOWLISTED_DOMAIN";
      normalizedDomain: string;
      matchedRuleDomain: string;
    }
  | {
      allowed: false;
      status: "EMPTY_ALLOWLIST" | "NON_ALLOWLISTED_DOMAIN" | "UNKNOWN_DOMAIN";
      normalizedDomain: string | null;
    };

export interface EmailAllowlistDeps {
  db: Database;
  redis?: Redis;
  clock?: Clock;
}

interface CachedRulesBucket {
  version: string;
  expiresAtMs: number;
  rules: Array<{ normalizedDomain: string; allowSubdomains: boolean }>;
}

const dbRulesCache = new WeakMap<object, CachedRulesBucket>();

/**
 * 标准化邮箱或裸域名（严格按文档顺序，拒绝对域名做子串/通配包含）：
 * 1. 若输入含 `@`，校验唯一 `@` 与非空本地名、拒绝控制字符/CRLF/空白；
 * 2. 拒绝 IP 字面量（`[...]`、IPv4、IPv6）、首点与连续点（空标签）；
 * 3. 去除单个合法尾随根点 `.`（禁止吞并多点）；
 * 4. 使用 UTS #46 IDNA (`domainToASCII`) 转换为 Punycode；
 * 5. 全部转为 ASCII 小写并逐标签校验 RFC 域名结构。
 */
export function normalizeEmailDomainForAllowlist(
  rawEmailOrDomain: string,
  options: { expectEmailAddress?: boolean } = {}
): NormalizedEmailDomainResult | null {
  if (typeof rawEmailOrDomain !== "string" || CONTROL_CHAR_REGEX.test(rawEmailOrDomain)) {
    return null;
  }
  const trimmed = rawEmailOrDomain.trim();
  if (!trimmed || CONTROL_OR_SPACE_REGEX.test(trimmed)) {
    return null;
  }

  let domainPart = trimmed;
  let localPart: string | null = null;
  const firstAt = trimmed.indexOf("@");
  if (firstAt !== -1 || options.expectEmailAddress) {
    if (firstAt <= 0) {
      return null;
    }
    const lastAt = trimmed.lastIndexOf("@");
    if (lastAt !== firstAt) {
      return null;
    }
    localPart = trimmed.slice(0, firstAt);
    domainPart = trimmed.slice(firstAt + 1);
    if (!localPart || localPart.length > 64 || !domainPart) {
      return null;
    }
  }

  // 拒绝方括号 IP 字面量及裸 IPv4 / IPv6 地址
  if (domainPart.startsWith("[") || domainPart.endsWith("]") || net.isIP(domainPart) !== 0) {
    return null;
  }

  // 仅清理单个合法尾随根点（如 gmail.com. -> gmail.com），但拒绝双尾点（gmail.com..）或首点（.gmail.com）
  if (domainPart.endsWith("..")) {
    return null;
  }
  if (domainPart.endsWith(".")) {
    domainPart = domainPart.slice(0, -1);
  }
  if (!domainPart || domainPart.startsWith(".") || domainPart.includes("..")) {
    return null;
  }

  // UTS #46 IDNA Punycode 转换
  const asciiDomain = domainToASCII(domainPart).toLowerCase();
  if (!asciiDomain || asciiDomain.length > MAX_DOMAIN_LENGTH || !asciiDomain.includes(".")) {
    return null;
  }

  if (net.isIP(asciiDomain) !== 0) {
    return null;
  }

  const labels = asciiDomain.split(".");
  for (const label of labels) {
    if (
      !label ||
      label.length > MAX_LABEL_LENGTH ||
      !ASCII_DOMAIN_LABEL_REGEX.test(label)
    ) {
      return null;
    }
  }
  // 顶级域不能是纯数字
  const tld = labels[labels.length - 1]!;
  if (/^\d+$/.test(tld)) {
    return null;
  }

  return {
    normalizedDomain: asciiDomain,
    emailLower: localPart ? `${localPart.toLowerCase()}@${asciiDomain}` : undefined,
  };
}

/**
 * 纯内存精确域名匹配（默认不允许子域名继承，除非规则显式 `allowSubdomains: true`）。
 */
export function matchDomainAgainstAllowlistRules(
  normalizedDomain: string,
  rules: ReadonlyArray<{ normalizedDomain: string; allowSubdomains: boolean }>
): { matched: true; ruleDomain: string } | { matched: false } {
  for (const rule of rules) {
    if (normalizedDomain === rule.normalizedDomain) {
      return { matched: true, ruleDomain: rule.normalizedDomain };
    }
    if (
      rule.allowSubdomains &&
      normalizedDomain.endsWith(`.${rule.normalizedDomain}`)
    ) {
      return { matched: true, ruleDomain: rule.normalizedDomain };
    }
  }
  return { matched: false };
}

async function readCacheVersion(redis?: Redis): Promise<string> {
  if (!redis) {
    return "no-redis";
  }
  try {
    return (await redis.get(REDIS_ALLOWLIST_VERSION_KEY)) ?? "0";
  } catch {
    return "err";
  }
}

export async function invalidateEmailAllowlistCache(
  deps: Pick<EmailAllowlistDeps, "db" | "redis">
): Promise<void> {
  dbRulesCache.delete(deps.db as unknown as object);
  if (deps.redis) {
    try {
      await deps.redis.incr(REDIS_ALLOWLIST_VERSION_KEY);
    } catch {
      // Redis 短时不可用时依靠进程缓存短 TTL 自动过期
    }
  }
}

async function loadActiveAllowlistRules(
  deps: EmailAllowlistDeps
): Promise<Array<{ normalizedDomain: string; allowSubdomains: boolean }>> {
  const nowMs = (deps.clock ?? systemClock).nowMs();
  const version = await readCacheVersion(deps.redis);
  const cached = dbRulesCache.get(deps.db as unknown as object);
  if (
    cached &&
    cached.version === version &&
    cached.expiresAtMs > nowMs &&
    version !== "no-redis" &&
    version !== "err"
  ) {
    return cached.rules;
  }

  const rows = await deps.db
    .select({
      normalizedDomain: emailDomainAllowlist.normalizedDomain,
      allowSubdomains: emailDomainAllowlist.allowSubdomains,
    })
    .from(emailDomainAllowlist)
    .where(eq(emailDomainAllowlist.isEnabled, true));

  dbRulesCache.set(deps.db as unknown as object, {
    version,
    expiresAtMs: nowMs + PROCESS_CACHE_TTL_MS,
    rules: rows,
  });

  return rows;
}

export async function isEmailAllowlistConfigured(db: Database): Promise<boolean> {
  const rows = await db
    .select({ id: emailDomainAllowlist.id })
    .from(emailDomainAllowlist)
    .where(eq(emailDomainAllowlist.isEnabled, true))
    .limit(1);
  return rows.length > 0;
}

export async function evaluateEmailDomainAllowance(
  deps: EmailAllowlistDeps,
  rawEmailOrDomain: string,
  options: { expectEmailAddress?: boolean } = { expectEmailAddress: true }
): Promise<EmailAllowanceDecision> {
  const parsed = normalizeEmailDomainForAllowlist(rawEmailOrDomain, options);
  if (!parsed) {
    return {
      allowed: false,
      status: "UNKNOWN_DOMAIN",
      normalizedDomain: null,
    };
  }

  const rules = await loadActiveAllowlistRules(deps);
  if (rules.length === 0) {
    return {
      allowed: false,
      status: "EMPTY_ALLOWLIST",
      normalizedDomain: parsed.normalizedDomain,
    };
  }

  const match = matchDomainAgainstAllowlistRules(parsed.normalizedDomain, rules);
  if (!match.matched) {
    return {
      allowed: false,
      status: "NON_ALLOWLISTED_DOMAIN",
      normalizedDomain: parsed.normalizedDomain,
    };
  }

  return {
    allowed: true,
    status: "ALLOWLISTED_DOMAIN",
    normalizedDomain: parsed.normalizedDomain,
    matchedRuleDomain: match.ruleDomain,
  };
}

export async function isEmailDomainAllowed(
  deps: EmailAllowlistDeps,
  rawEmailOrDomain: string,
  options?: { expectEmailAddress?: boolean }
): Promise<boolean> {
  const decision = await evaluateEmailDomainAllowance(deps, rawEmailOrDomain, options);
  return decision.allowed;
}

/**
 * 集中式 Default-Deny 校验入口：
 * 非白名单、空白名单或异常域名统一抛 `403 EMAIL_DOMAIN_NOT_ALLOWED`，绝不暴露内部白名单明细。
 */
export async function assertEmailDomainAllowed(
  deps: EmailAllowlistDeps,
  rawEmailOrDomain: string,
  options?: { expectEmailAddress?: boolean }
): Promise<{ normalizedDomain: string }> {
  const decision = await evaluateEmailDomainAllowance(deps, rawEmailOrDomain, options);
  if (!decision.allowed) {
    throw new IdentityError(
      "EMAIL_DOMAIN_NOT_ALLOWED",
      403,
      "当前邮箱域名暂未开放使用，请更换受支持的邮箱域名"
    );
  }
  return { normalizedDomain: decision.normalizedDomain };
}

export async function listEmailDomainAllowlist(
  db: Database,
  auditLimit: number = 30
): Promise<{
  entries: EmailAllowlistRule[];
  audits: EmailAllowlistAuditItem[];
}> {
  const [entryRows, auditRows] = await Promise.all([
    db
      .select()
      .from(emailDomainAllowlist)
      .orderBy(emailDomainAllowlist.normalizedDomain),
    db
      .select()
      .from(emailDomainAllowlistAudits)
      .orderBy(desc(emailDomainAllowlistAudits.createdAt), desc(emailDomainAllowlistAudits.id))
      .limit(Math.max(1, Math.min(100, auditLimit))),
  ]);

  return {
    entries: entryRows.map((r) => ({
      id: r.id,
      normalizedDomain: r.normalizedDomain,
      isEnabled: r.isEnabled,
      allowSubdomains: r.allowSubdomains,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
    audits: auditRows.map((a) => ({
      publicId: a.publicId,
      action: a.action,
      normalizedDomain: a.normalizedDomain,
      actorLabel: a.actorLabel,
      source: a.source,
      beforeState: a.beforeState ?? null,
      afterState: a.afterState ?? null,
      reason: a.reason,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

/**
 * 受控初始化引导写入（供 `bootstrap-allowlist` CLI 与测试隔离种子调用，绝不绕过审计日志）。
 */
export async function bootstrapEmailDomainAllowlist(
  deps: EmailAllowlistDeps,
  input: {
    domains: Array<
      | string
      | { domain: string; allowSubdomains?: boolean; note?: string }
    >;
    actorLabel: string;
    reason: string;
    source?: "bootstrap_cli" | "test_setup";
  }
): Promise<{ addedOrUpdated: string[] }> {
  const reason = input.reason.trim();
  const actorLabel = input.actorLabel.trim();
  if (reason.length < 2) {
    throw new IdentityError("INVALID_REASON", 400, "初始化白名单必须提供明确审批理由");
  }
  if (!actorLabel) {
    throw new IdentityError("INVALID_ACTOR", 400, "必须提供受控执行人标识");
  }
  if (input.domains.length === 0) {
    throw new IdentityError("INVALID_DOMAIN_LIST", 400, "初始化域名列表不能为空");
  }

  const now = (deps.clock ?? systemClock).now();
  const normalizedEntries = input.domains.map((item) => {
    const rawDomain = typeof item === "string" ? item : item.domain;
    const parsed = normalizeEmailDomainForAllowlist(rawDomain, { expectEmailAddress: false });
    if (!parsed) {
      throw new IdentityError("INVALID_EMAIL_DOMAIN", 400, `无效的邮箱域名格式: ${rawDomain}`);
    }
    return {
      normalizedDomain: parsed.normalizedDomain,
      allowSubdomains: typeof item === "string" ? false : Boolean(item.allowSubdomains),
      note: typeof item === "string" ? "" : (item.note ?? "").trim().slice(0, 240),
    };
  });

  await deps.db.transaction(async (tx) => {
    for (const entry of normalizedEntries) {
      const existing = await tx
        .select()
        .from(emailDomainAllowlist)
        .where(eq(emailDomainAllowlist.normalizedDomain, entry.normalizedDomain))
        .for("update")
        .limit(1);

      const prev = existing[0] ?? null;
      if (prev) {
        await tx
          .update(emailDomainAllowlist)
          .set({
            isEnabled: true,
            allowSubdomains: entry.allowSubdomains,
            note: entry.note || prev.note,
            updatedAt: now,
          })
          .where(eq(emailDomainAllowlist.id, prev.id));
      } else {
        await tx.insert(emailDomainAllowlist).values({
          normalizedDomain: entry.normalizedDomain,
          isEnabled: true,
          allowSubdomains: entry.allowSubdomains,
          note: entry.note,
          createdByAccountId: null,
          createdAt: now,
          updatedAt: now,
        });
      }

      await withPublicIdCollisionRetry(async (publicId) => {
        await tx.insert(emailDomainAllowlistAudits).values({
          publicId,
          action: prev ? "bootstrap_enable" : "bootstrap_add",
          normalizedDomain: entry.normalizedDomain,
          actorAccountId: null,
          actorLabel,
          source: input.source ?? "bootstrap_cli",
          beforeState: prev
            ? {
                isEnabled: prev.isEnabled,
                allowSubdomains: prev.allowSubdomains,
                note: prev.note,
              }
            : null,
          afterState: {
            isEnabled: true,
            allowSubdomains: entry.allowSubdomains,
            note: entry.note || prev?.note || "",
          },
          reason,
          createdAt: now,
        });
      });
    }
  });

  await invalidateEmailAllowlistCache(deps);
  return { addedOrUpdated: normalizedEntries.map((e) => e.normalizedDomain) };
}

export async function addEmailDomainAllowlistEntry(
  deps: EmailAllowlistDeps,
  input: {
    actorAccountId: number;
    actorUsername: string;
    domain: string;
    allowSubdomains?: boolean;
    note?: string;
    reason: string;
  }
): Promise<EmailAllowlistRule> {
  const reason = input.reason.trim();
  if (reason.length < 2 || reason.length > 500) {
    throw new IdentityError("INVALID_REASON", 400, "修改白名单必须填写 2–500 字符的原因");
  }
  const parsed = normalizeEmailDomainForAllowlist(input.domain, {
    expectEmailAddress: false,
  });
  if (!parsed) {
    throw new IdentityError("INVALID_EMAIL_DOMAIN", 400, "请输入合法的邮箱域名（如 example.com）");
  }

  const now = (deps.clock ?? systemClock).now();
  const allowSubdomains = Boolean(input.allowSubdomains);
  const note = (input.note ?? "").trim().slice(0, 240);

  const row = await deps.db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(emailDomainAllowlist)
      .where(eq(emailDomainAllowlist.normalizedDomain, parsed.normalizedDomain))
      .for("update")
      .limit(1);

    const prev = existing[0] ?? null;
    let saved: typeof emailDomainAllowlist.$inferSelect;
    if (prev) {
      const updated = await tx
        .update(emailDomainAllowlist)
        .set({
          isEnabled: true,
          allowSubdomains,
          note: note || prev.note,
          updatedAt: now,
        })
        .where(eq(emailDomainAllowlist.id, prev.id))
        .returning();
      saved = updated[0]!;
    } else {
      const inserted = await tx
        .insert(emailDomainAllowlist)
        .values({
          normalizedDomain: parsed.normalizedDomain,
          isEnabled: true,
          allowSubdomains,
          note,
          createdByAccountId: input.actorAccountId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      saved = inserted[0]!;
    }

    await withPublicIdCollisionRetry(async (publicId) => {
      await tx.insert(emailDomainAllowlistAudits).values({
        publicId,
        action: prev ? "enable_or_update" : "add",
        normalizedDomain: parsed.normalizedDomain,
        actorAccountId: input.actorAccountId,
        actorLabel: input.actorUsername,
        source: "admin_api",
        beforeState: prev
          ? {
              isEnabled: prev.isEnabled,
              allowSubdomains: prev.allowSubdomains,
              note: prev.note,
            }
          : null,
        afterState: {
          isEnabled: saved.isEnabled,
          allowSubdomains: saved.allowSubdomains,
          note: saved.note,
        },
        reason,
        createdAt: now,
      });
    });

    return saved;
  });

  await invalidateEmailAllowlistCache(deps);

  return {
    id: row.id,
    normalizedDomain: row.normalizedDomain,
    isEnabled: row.isEnabled,
    allowSubdomains: row.allowSubdomains,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 移出（禁用）允许域名：
 * 强制实施防自我锁死守卫——若操作会导致全站无任何活跃允许域名，或导致操作人及全站全部活跃 Admin 失去允许域，
 * 立即抛 `409 ALLOWLIST_CANNOT_BE_EMPTIED`。
 */
export async function removeEmailDomainAllowlistEntry(
  deps: EmailAllowlistDeps,
  input: {
    actorAccountId: number;
    actorUsername: string;
    domain: string;
    reason: string;
  }
): Promise<{ normalizedDomain: string; removed: true }> {
  const reason = input.reason.trim();
  if (reason.length < 2 || reason.length > 500) {
    throw new IdentityError("INVALID_REASON", 400, "移出白名单必须填写 2–500 字符的原因");
  }
  const parsed = normalizeEmailDomainForAllowlist(input.domain, {
    expectEmailAddress: false,
  });
  if (!parsed) {
    throw new IdentityError("INVALID_EMAIL_DOMAIN", 400, "无效的邮箱域名参数");
  }

  const now = (deps.clock ?? systemClock).now();

  await deps.db.transaction(async (tx) => {
    const allEnabled = await tx
      .select()
      .from(emailDomainAllowlist)
      .where(eq(emailDomainAllowlist.isEnabled, true))
      .for("update");

    const target = allEnabled.find((r) => r.normalizedDomain === parsed.normalizedDomain);
    if (!target) {
      throw new IdentityError("ALLOWLIST_DOMAIN_NOT_FOUND", 404, "该域名当前未在启用白名单中");
    }

    const remainingRules = allEnabled.filter(
      (r) => r.normalizedDomain !== parsed.normalizedDomain
    );
    if (remainingRules.length === 0) {
      throw new IdentityError(
        "ALLOWLIST_CANNOT_BE_EMPTIED",
        409,
        "禁止清空全站最后一条活跃允许邮箱域名，以免导致系统整体及管理员自我锁死"
      );
    }

    // 检查移除后操作者自身或全站所有活跃 Admin 是否均失去可用域名
    const activeAdmins = await tx
      .select({ id: accounts.id, emailLower: accounts.emailLower })
      .from(accounts)
      .where(
        and(
          eq(accounts.role, "admin"),
          eq(accounts.status, "active"),
          isNull(accounts.deletedAt),
          sql`${accounts.emailVerifiedAt} IS NOT NULL`
        )
      );

    if (activeAdmins.length > 0) {
      const remainingSimpleRules = remainingRules.map((r) => ({
        normalizedDomain: r.normalizedDomain,
        allowSubdomains: r.allowSubdomains,
      }));
      const remainingAdminCount = activeAdmins.filter((admin) => {
        if (!admin.emailLower) return false;
        const p = normalizeEmailDomainForAllowlist(admin.emailLower, {
          expectEmailAddress: true,
        });
        if (!p) return false;
        return matchDomainAgainstAllowlistRules(p.normalizedDomain, remainingSimpleRules).matched;
      }).length;

      if (remainingAdminCount === 0) {
        throw new IdentityError(
          "ALLOWLIST_CANNOT_BE_EMPTIED",
          409,
          "移出该域名将导致全站所有活跃管理员账号同时失去可用邮箱域名，系统已拦截以防锁死"
        );
      }
    }

    await tx
      .update(emailDomainAllowlist)
      .set({ isEnabled: false, updatedAt: now })
      .where(eq(emailDomainAllowlist.id, target.id));

    await withPublicIdCollisionRetry(async (publicId) => {
      await tx.insert(emailDomainAllowlistAudits).values({
        publicId,
        action: "disable",
        normalizedDomain: target.normalizedDomain,
        actorAccountId: input.actorAccountId,
        actorLabel: input.actorUsername,
        source: "admin_api",
        beforeState: {
          isEnabled: target.isEnabled,
          allowSubdomains: target.allowSubdomains,
          note: target.note,
        },
        afterState: {
          isEnabled: false,
          allowSubdomains: target.allowSubdomains,
          note: target.note,
        },
        reason,
        createdAt: now,
      });
    });
  });

  await invalidateEmailAllowlistCache(deps);
  return { normalizedDomain: parsed.normalizedDomain, removed: true };
}
