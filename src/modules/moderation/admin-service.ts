import { and, desc, eq } from "drizzle-orm";
import type Redis from "ioredis";
import { z } from "zod";
import {
  CREDIT_POLICY_CONFIG_KEY,
  creditPolicySchema,
  TRUST_LEVEL_POLICY_CONFIG_KEY,
  trustLevelPolicySchema,
} from "@/modules/engagement";
import {
  banAccountPermanently,
  clearManualTrustLevelOverride,
  createInviteCode,
  getAccountModerationProfile,
  getAccountTrustLevelOverview,
  getPublicAuthorsByIds,
  getRegistrationPolicy,
  IdentityError,
  listInviteCodes,
  REGISTRATION_POLICY_CONFIG_KEY,
  resolvePublicProfileByUsername,
  revokeInviteCode,
  setAccountModeratorRole,
  setManualTrustLevelOverride,
  setRegistrationPolicy,
  type AccountModerationProfile,
  type AccountTrustLevelOverview,
  type CreatedInviteCodeResult,
  type InviteCodeItem,
  type PermanentBanResult,
  type RegistrationMode,
} from "@/modules/identity";
import {
  createNode,
  createTab,
  listAllNodesForAdmin,
  listAllTabsForAdmin,
  listNodesByIds,
  TaxonomyError,
  updateNode,
  updateTab,
  type AdminNodeRecord,
  type AdminTabRecord,
  type SeedNodeInput,
  type SeedTabInput,
} from "@/modules/taxonomy";
import { systemClock, type Clock } from "@/shared/clock";
import {
  ANTI_FLOOD_POLICY_CONFIG_KEY,
  antiFloodPolicySchema,
  DEFAULT_ANTI_FLOOD_POLICY,
  type AntiFloodPolicyConfig,
} from "@/shared/config/anti-flood";
import {
  getSystemConfig,
  upsertSystemConfig,
} from "@/shared/config/system-config-store";
import { v1DefaultConfigSchema } from "@/shared/config/v1-defaults";
import type { Database } from "@/shared/db";
import { ModerationError } from "./errors";
import {
  assertAdminRole,
  assertCanModerateAccount,
  type ModerationActor,
} from "./permissions";
import { nodeModerators } from "./schema";
import { appendModerationLog } from "./service";

export const V1_FEATURE_DEFAULTS_CONFIG_KEY = "v1.feature_defaults" as const;

const registrationPolicyValueSchema = z.object({
  mode: z.enum(["open", "invite_only"]),
});

const v1FeatureDefaultsPatchSchema = v1DefaultConfigSchema.partial().refine(
  (val) => Object.keys(val).length > 0,
  "至少需要提供一个有效的配置项"
);

export type AllowedAdminConfigKey =
  | typeof REGISTRATION_POLICY_CONFIG_KEY
  | typeof CREDIT_POLICY_CONFIG_KEY
  | typeof TRUST_LEVEL_POLICY_CONFIG_KEY
  | typeof V1_FEATURE_DEFAULTS_CONFIG_KEY
  | typeof ANTI_FLOOD_POLICY_CONFIG_KEY;

export interface AdminModeratorBindingItem {
  accountPublicId: string;
  username: string | null;
  displayName: string;
  nodeSlug: string;
  nodeName: string;
  createdAt: string;
}

export interface AdminEditableConfigItem {
  key: AllowedAdminConfigKey;
  description: string;
  value: unknown;
}

function assertNonEmptyReason(reason: string, actionLabel: string): string {
  const trimmed = reason.trim();
  if (trimmed.length < 2 || trimmed.length > 500) {
    throw new ModerationError(
      "INVALID_REASON",
      400,
      `${actionLabel}必须填写 2–500 字的原因`
    );
  }
  return trimmed;
}

function rethrowMappedError(error: unknown): never {
  if (error instanceof ModerationError) {
    throw error;
  }
  if (error instanceof TaxonomyError || error instanceof IdentityError) {
    throw new ModerationError(error.code, error.status, error.message);
  }
  throw error;
}

async function resolveTargetAccount(
  db: Database,
  identifier: string
): Promise<AccountModerationProfile> {
  const trimmed = identifier.trim();
  if (!trimmed) {
    throw new ModerationError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在");
  }
  const byPublicId = await getAccountModerationProfile(db, trimmed);
  if (byPublicId) {
    return byPublicId;
  }

  const byUsername = await resolvePublicProfileByUsername(db, trimmed);
  if (byUsername.kind === "active") {
    const resolved = await getAccountModerationProfile(db, byUsername.profile.publicId);
    if (resolved) {
      return resolved;
    }
  } else if (byUsername.kind === "alias_redirect") {
    const canonical = await resolvePublicProfileByUsername(
      db,
      byUsername.canonicalUsername
    );
    if (canonical.kind === "active") {
      const resolved = await getAccountModerationProfile(db, canonical.profile.publicId);
      if (resolved) {
        return resolved;
      }
    }
  }

  throw new ModerationError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在");
}

export async function adminListTaxonomy(
  db: Database,
  actor: ModerationActor
): Promise<{ tabs: AdminTabRecord[]; nodes: AdminNodeRecord[] }> {
  assertAdminRole(actor);
  const [tabs, nodes] = await Promise.all([
    listAllTabsForAdmin(db),
    listAllNodesForAdmin(db),
  ]);
  return { tabs, nodes };
}

export async function adminCreateTab(
  db: Database,
  actor: ModerationActor,
  input: SeedTabInput & { reason?: string; now?: Date }
): Promise<AdminTabRecord> {
  assertAdminRole(actor);
  const now = input.now ?? systemClock.now();
  try {
    const created = await createTab(db, input);
    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "taxonomy_tab_create",
      targetType: "tab",
      targetPublicId: created.slug,
      beforeState: "",
      afterState: JSON.stringify({
        name: created.name,
        sortOrder: created.sortOrder,
        isActive: created.isActive,
      }),
      reason: input.reason?.trim() || "管理员创建分类",
      now,
    });
    return created;
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminUpdateTab(
  db: Database,
  actor: ModerationActor,
  slug: string,
  input: {
    name?: string;
    description?: string;
    sortOrder?: number;
    isActive?: boolean;
    reason?: string;
    now?: Date;
  }
): Promise<AdminTabRecord> {
  assertAdminRole(actor);
  const now = input.now ?? systemClock.now();
  try {
    const updated = await updateTab(db, slug, input);
    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "taxonomy_tab_update",
      targetType: "tab",
      targetPublicId: updated.slug,
      beforeState: "",
      afterState: JSON.stringify({
        name: updated.name,
        sortOrder: updated.sortOrder,
        isActive: updated.isActive,
      }),
      reason: input.reason?.trim() || "管理员更新分类",
      now,
    });
    return updated;
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminCreateNode(
  db: Database,
  actor: ModerationActor,
  input: SeedNodeInput & { reason?: string; now?: Date }
): Promise<AdminNodeRecord> {
  assertAdminRole(actor);
  const now = input.now ?? systemClock.now();
  try {
    const created = await createNode(db, input);
    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "taxonomy_node_create",
      targetType: "node",
      targetPublicId: created.slug,
      nodeId: created.id,
      beforeState: "",
      afterState: JSON.stringify({
        tabSlug: created.tabSlug,
        name: created.name,
        isTradeEnabled: created.isTradeEnabled,
        sortOrder: created.sortOrder,
        isActive: created.isActive,
      }),
      reason: input.reason?.trim() || "管理员创建版块",
      now,
    });
    return created;
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminUpdateNode(
  db: Database,
  actor: ModerationActor,
  slug: string,
  input: {
    tabSlug?: string;
    name?: string;
    description?: string;
    isTradeEnabled?: boolean;
    sortOrder?: number;
    isActive?: boolean;
    reason?: string;
    now?: Date;
  }
): Promise<AdminNodeRecord> {
  assertAdminRole(actor);
  const now = input.now ?? systemClock.now();
  try {
    const updated = await updateNode(db, slug, input);
    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "taxonomy_node_update",
      targetType: "node",
      targetPublicId: updated.slug,
      nodeId: updated.id,
      beforeState: "",
      afterState: JSON.stringify({
        tabSlug: updated.tabSlug,
        name: updated.name,
        isTradeEnabled: updated.isTradeEnabled,
        sortOrder: updated.sortOrder,
        isActive: updated.isActive,
      }),
      reason: input.reason?.trim() || "管理员更新版块",
      now,
    });
    return updated;
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminListNodeModerators(
  db: Database,
  actor: ModerationActor
): Promise<AdminModeratorBindingItem[]> {
  assertAdminRole(actor);
  const rows = await db
    .select({
      accountId: nodeModerators.accountId,
      nodeId: nodeModerators.nodeId,
      createdAt: nodeModerators.createdAt,
    })
    .from(nodeModerators)
    .orderBy(desc(nodeModerators.createdAt), desc(nodeModerators.id));

  if (rows.length === 0) {
    return [];
  }

  const [authorMap, nodeList] = await Promise.all([
    getPublicAuthorsByIds(
      db,
      rows.map((r) => r.accountId)
    ),
    listNodesByIds(
      db,
      rows.map((r) => r.nodeId)
    ),
  ]);
  const nodeMap = new Map(nodeList.map((n) => [n.id, n]));

  return rows.map((row) => {
    const author = authorMap.get(row.accountId);
    const node = nodeMap.get(row.nodeId);
    return {
      accountPublicId: author?.publicId ?? String(row.accountId),
      username: author?.username ?? null,
      displayName: author?.displayName ?? "未知用户",
      nodeSlug: node?.slug ?? String(row.nodeId),
      nodeName: node?.name ?? "未知版块",
      createdAt: row.createdAt.toISOString(),
    };
  });
}

/**
 * 分配或撤销 Moderator（支持全站 global 与指定 Node scope）：
 * - 全站 Moderator 会将角色设/撤回，并清除 node_moderators 限定绑定；
 * - 节点级 Moderator 自动同步将账户角色升为 moderator；若撤销最后一个 Node 授权则降回 member，防止自动提权为全站版主。
 */
export async function adminAssignModerator(
  db: Database,
  actor: ModerationActor,
  input: {
    targetIdentifier: string;
    scope: "global" | "node";
    nodeSlug?: string;
    revoke?: boolean;
    reason: string;
    now?: Date;
  }
): Promise<{
  accountPublicId: string;
  username: string;
  role: string;
  scope: "global" | "node";
  nodeSlug?: string;
  revoked: boolean;
}> {
  assertAdminRole(actor);
  const reason = assertNonEmptyReason(input.reason, "分配/撤销 Moderator ");
  const now = input.now ?? systemClock.now();
  const target = await resolveTargetAccount(db, input.targetIdentifier);

  try {
    if (input.scope === "global") {
      await db.delete(nodeModerators).where(eq(nodeModerators.accountId, target.accountId));
      const roleRes = await setAccountModeratorRole(db, {
        accountId: target.accountId,
        role: input.revoke ? "member" : "moderator",
        now,
      });

      await appendModerationLog(db, {
        actorAccountId: actor.accountId,
        actorRole: "admin",
        action: input.revoke ? "global_moderator_revoke" : "global_moderator_grant",
        targetType: "account",
        targetPublicId: target.publicId,
        beforeState: roleRes.previousRole,
        afterState: roleRes.newRole,
        reason,
        now,
      });

      return {
        accountPublicId: target.publicId,
        username: target.username,
        role: roleRes.newRole,
        scope: "global",
        revoked: Boolean(input.revoke),
      };
    }

    const nodeSlug = input.nodeSlug?.trim().toLowerCase() ?? "";
    if (!nodeSlug) {
      throw new ModerationError("NODE_SLUG_REQUIRED", 400, "版块级授权必须指定目标版块");
    }

    const allNodes = await listAllNodesForAdmin(db);
    const targetNode = allNodes.find((n) => n.slug === nodeSlug);
    if (!targetNode) {
      throw new ModerationError("NODE_NOT_FOUND", 404, `版块 "${nodeSlug}" 不存在`);
    }

    if (input.revoke) {
      await db
        .delete(nodeModerators)
        .where(
          and(
            eq(nodeModerators.accountId, target.accountId),
            eq(nodeModerators.nodeId, targetNode.id)
          )
        );

      const remaining = await db
        .select({ nodeId: nodeModerators.nodeId })
        .from(nodeModerators)
        .where(eq(nodeModerators.accountId, target.accountId));

      let effectiveRole = target.role;
      if (remaining.length === 0 && target.role === "moderator") {
        const demoted = await setAccountModeratorRole(db, {
          accountId: target.accountId,
          role: "member",
          now,
        });
        effectiveRole = demoted.newRole;
      }

      await appendModerationLog(db, {
        actorAccountId: actor.accountId,
        actorRole: "admin",
        action: "node_moderator_revoke",
        targetType: "account",
        targetPublicId: target.publicId,
        nodeId: targetNode.id,
        beforeState: targetNode.slug,
        afterState: `role=${effectiveRole}`,
        reason,
        now,
      });

      return {
        accountPublicId: target.publicId,
        username: target.username,
        role: effectiveRole,
        scope: "node",
        nodeSlug: targetNode.slug,
        revoked: true,
      };
    }

    let effectiveRole = target.role;
    if (target.role === "member") {
      const promoted = await setAccountModeratorRole(db, {
        accountId: target.accountId,
        role: "moderator",
        now,
      });
      effectiveRole = promoted.newRole;
    }

    await db
      .insert(nodeModerators)
      .values({
        accountId: target.accountId,
        nodeId: targetNode.id,
        grantedByAccountId: actor.accountId,
        createdAt: now,
      })
      .onConflictDoNothing({
        target: [nodeModerators.accountId, nodeModerators.nodeId],
      });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "node_moderator_grant",
      targetType: "account",
      targetPublicId: target.publicId,
      nodeId: targetNode.id,
      beforeState: target.role,
      afterState: `${targetNode.slug}(role=${effectiveRole})`,
      reason,
      now,
    });

    return {
      accountPublicId: target.publicId,
      username: target.username,
      role: effectiveRole,
      scope: "node",
      nodeSlug: targetNode.slug,
      revoked: false,
    };
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminGetAccountTrustLevel(
  db: Database,
  actor: ModerationActor,
  targetIdentifier: string
): Promise<{
  accountPublicId: string;
  username: string;
  role: string;
  status: string;
  overview: AccountTrustLevelOverview;
}> {
  assertAdminRole(actor);
  const target = await resolveTargetAccount(db, targetIdentifier);
  try {
    const overview = await getAccountTrustLevelOverview(db, target.accountId);
    if (!overview) {
      throw new ModerationError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在或已注销");
    }
    return {
      accountPublicId: target.publicId,
      username: target.username,
      role: target.role,
      status: target.status,
      overview,
    };
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminSetTrustLevelOverride(
  db: Database,
  actor: ModerationActor,
  input: {
    targetIdentifier: string;
    targetLevel: number;
    reason: string;
    now?: Date;
  }
): Promise<{
  accountPublicId: string;
  username: string;
  overview: AccountTrustLevelOverview;
}> {
  assertAdminRole(actor);
  const reason = assertNonEmptyReason(input.reason, "手动调整 Trust Level ");
  const now = input.now ?? systemClock.now();
  const target = await resolveTargetAccount(db, input.targetIdentifier);

  try {
    const before = await getAccountTrustLevelOverview(db, target.accountId);
    if (!before) {
      throw new ModerationError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在或已注销");
    }
    const overview = await setManualTrustLevelOverride(db, {
      accountId: target.accountId,
      targetLevel: input.targetLevel,
      reason,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "trust_level_override",
      targetType: "account",
      targetPublicId: target.publicId,
      beforeState: JSON.stringify({
        effectiveLevel: before.effectiveLevel,
        automaticLevel: before.automaticLevel,
        manualOverride: before.manualOverride,
      }),
      afterState: JSON.stringify({
        effectiveLevel: overview.effectiveLevel,
        automaticLevel: overview.automaticLevel,
        manualOverride: overview.manualOverride,
      }),
      reason,
      now,
    });

    return {
      accountPublicId: target.publicId,
      username: target.username,
      overview,
    };
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminClearTrustLevelOverride(
  db: Database,
  actor: ModerationActor,
  input: {
    targetIdentifier: string;
    reason: string;
    now?: Date;
  }
): Promise<{
  accountPublicId: string;
  username: string;
  overview: AccountTrustLevelOverview;
}> {
  assertAdminRole(actor);
  const reason = assertNonEmptyReason(input.reason, "解除 Trust Level 手动覆盖");
  const now = input.now ?? systemClock.now();
  const target = await resolveTargetAccount(db, input.targetIdentifier);

  try {
    const before = await getAccountTrustLevelOverview(db, target.accountId);
    if (!before) {
      throw new ModerationError("ACCOUNT_NOT_FOUND", 404, "目标账户不存在或已注销");
    }
    const overview = await clearManualTrustLevelOverride(db, {
      accountId: target.accountId,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "trust_level_override_clear",
      targetType: "account",
      targetPublicId: target.publicId,
      beforeState: JSON.stringify({
        effectiveLevel: before.effectiveLevel,
        automaticLevel: before.automaticLevel,
        manualOverride: before.manualOverride,
      }),
      afterState: JSON.stringify({
        effectiveLevel: overview.effectiveLevel,
        automaticLevel: overview.automaticLevel,
        manualOverride: overview.manualOverride,
      }),
      reason,
      now,
    });

    return {
      accountPublicId: target.publicId,
      username: target.username,
      overview,
    };
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminGetRegistrationOverview(
  db: Database,
  actor: ModerationActor
): Promise<{ mode: RegistrationMode; inviteCodes: InviteCodeItem[] }> {
  assertAdminRole(actor);
  const [policy, codes] = await Promise.all([
    getRegistrationPolicy(db),
    listInviteCodes(db, { limit: 100 }),
  ]);
  return {
    mode: policy.mode,
    inviteCodes: codes,
  };
}

export async function adminSetRegistrationMode(
  db: Database,
  actor: ModerationActor,
  input: { mode: RegistrationMode; reason?: string; now?: Date }
): Promise<{ mode: RegistrationMode }> {
  assertAdminRole(actor);
  const now = input.now ?? systemClock.now();
  try {
    const before = await getRegistrationPolicy(db);
    const updated = await setRegistrationPolicy(db, input.mode);

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "registration_mode_update",
      targetType: "config",
      targetPublicId: REGISTRATION_POLICY_CONFIG_KEY,
      beforeState: before.mode,
      afterState: updated.mode,
      reason: input.reason?.trim() || "管理员更新注册准入模式",
      now,
    });

    return updated;
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminCreateInviteCode(
  db: Database,
  actor: ModerationActor,
  input: { note?: string; expiresInHours?: number | null; reason?: string; now?: Date }
): Promise<CreatedInviteCodeResult> {
  assertAdminRole(actor);
  const now = input.now ?? systemClock.now();
  try {
    const created = await createInviteCode(db, {
      createdByAccountId: actor.accountId,
      note: input.note,
      expiresInHours: input.expiresInHours,
      now,
    });

    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "invite_code_create",
      targetType: "invite_code",
      targetPublicId: created.publicId,
      beforeState: "",
      afterState: created.codePreview,
      reason: input.reason?.trim() || input.note?.trim() || "管理员生成一次性邀请码",
      now,
    });

    return created;
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminRevokeInviteCode(
  db: Database,
  actor: ModerationActor,
  input: { publicId: string; reason?: string; now?: Date }
): Promise<{ publicId: string; codePreview: string }> {
  assertAdminRole(actor);
  const now = input.now ?? systemClock.now();
  try {
    const revoked = await revokeInviteCode(db, input.publicId, now);
    await appendModerationLog(db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "invite_code_revoke",
      targetType: "invite_code",
      targetPublicId: revoked.publicId,
      beforeState: "unused",
      afterState: "revoked",
      reason: input.reason?.trim() || "管理员作废未使用邀请码",
      now,
    });
    return revoked;
  } catch (error) {
    rethrowMappedError(error);
  }
}

export async function adminGetEditableConfigs(
  db: Database,
  actor: ModerationActor
): Promise<AdminEditableConfigItem[]> {
  assertAdminRole(actor);
  const [regPolicy, creditPolicy, tlPolicy, featureDefaults, antiFloodPolicy] = await Promise.all([
    getSystemConfig<unknown>(db, REGISTRATION_POLICY_CONFIG_KEY),
    getSystemConfig<unknown>(db, CREDIT_POLICY_CONFIG_KEY),
    getSystemConfig<unknown>(db, TRUST_LEVEL_POLICY_CONFIG_KEY),
    getSystemConfig<unknown>(db, V1_FEATURE_DEFAULTS_CONFIG_KEY),
    getSystemConfig<AntiFloodPolicyConfig>(db, ANTI_FLOOD_POLICY_CONFIG_KEY),
  ]);

  return [
    {
      key: REGISTRATION_POLICY_CONFIG_KEY,
      description: "注册模式配置（open / invite_only）",
      value: regPolicy ?? { mode: "open" },
    },
    {
      key: CREDIT_POLICY_CONFIG_KEY,
      description: "Credit 积分策略（需管理员显式配置，源码不硬编码未批准数值）",
      value: creditPolicy,
    },
    {
      key: TRUST_LEVEL_POLICY_CONFIG_KEY,
      description: "TL0–TL7 自动评估规则（需管理员显式配置，源码不硬编码未批准数值）",
      value: tlPolicy,
    },
    {
      key: V1_FEATURE_DEFAULTS_CONFIG_KEY,
      description: "已批准 V1 默认参数覆盖（如 editWindowMinutes、appendMaxCount、tradeAutoExpireDays 等）",
      value: featureDefaults,
    },
    {
      key: ANTI_FLOOD_POLICY_CONFIG_KEY,
      description: "词级防灌水策略（开关、触发词表、基础冷却秒数、递增倍数、上限及豁免版块/等级）",
      value: antiFloodPolicy ?? DEFAULT_ANTI_FLOOD_POLICY,
    },
  ];
}

export async function adminUpdateSystemConfig(
  db: Database,
  actor: ModerationActor,
  input: {
    key: string;
    value: unknown;
    reason?: string;
    now?: Date;
  }
): Promise<AdminEditableConfigItem> {
  assertAdminRole(actor);
  const now = input.now ?? systemClock.now();
  const key = input.key.trim();

  let validatedValue: unknown;
  let description = "";

  if (key === REGISTRATION_POLICY_CONFIG_KEY) {
    const parsed = registrationPolicyValueSchema.safeParse(input.value);
    if (!parsed.success) {
      throw new ModerationError("INVALID_CONFIG_VALUE", 400, "注册策略参数格式无效");
    }
    validatedValue = parsed.data;
    description = "注册准入模式：open / invite_only";
  } else if (key === CREDIT_POLICY_CONFIG_KEY) {
    const parsed = creditPolicySchema.safeParse(input.value);
    if (!parsed.success) {
      throw new ModerationError(
        "INVALID_CONFIG_VALUE",
        400,
        `Credit 策略参数校验失败：${parsed.error.issues[0]?.message ?? "格式错误"}`
      );
    }
    validatedValue = parsed.data;
    description = "Credit 积分计算与每日上限配置";
  } else if (key === TRUST_LEVEL_POLICY_CONFIG_KEY) {
    const parsed = trustLevelPolicySchema.safeParse(input.value);
    if (!parsed.success) {
      throw new ModerationError(
        "INVALID_CONFIG_VALUE",
        400,
        `TL 评估策略参数校验失败：${parsed.error.issues[0]?.message ?? "格式错误"}`
      );
    }
    validatedValue = parsed.data;
    description = "TL0–TL7 自动晋升与降级规则配置";
  } else if (key === V1_FEATURE_DEFAULTS_CONFIG_KEY) {
    const parsed = v1FeatureDefaultsPatchSchema.safeParse(input.value);
    if (!parsed.success) {
      throw new ModerationError(
        "INVALID_CONFIG_VALUE",
        400,
        `V1 默认参数格式无效：${parsed.error.issues[0]?.message ?? "格式错误"}`
      );
    }
    validatedValue = parsed.data;
    description = "已批准 V1 默认运行参数配置";
  } else if (key === ANTI_FLOOD_POLICY_CONFIG_KEY) {
    const parsed = antiFloodPolicySchema.safeParse(input.value);
    if (!parsed.success) {
      throw new ModerationError(
        "INVALID_CONFIG_VALUE",
        400,
        `防灌水策略参数校验失败：${parsed.error.issues[0]?.message ?? "格式错误"}`
      );
    }
    validatedValue = parsed.data;
    description = "词级防灌水开关、触发词表、冷却与豁免配置";
  } else {
    throw new ModerationError(
      "CONFIG_KEY_NOT_ALLOWED",
      400,
      `不支持通过管理后台修改配置键 "${key}"`
    );
  }

  const prevValue = await getSystemConfig<unknown>(db, key);
  await upsertSystemConfig(db, key, validatedValue, description);

  await appendModerationLog(db, {
    actorAccountId: actor.accountId,
    actorRole: "admin",
    action: "system_config_update",
    targetType: "config",
    targetPublicId: key,
    beforeState: prevValue !== null ? JSON.stringify(prevValue) : "null",
    afterState: JSON.stringify(validatedValue),
    reason: input.reason?.trim() || `管理员更新系统配置 ${key}`,
    now,
  });

  return {
    key: key as AllowedAdminConfigKey,
    description,
    value: validatedValue,
  };
}

/**
 * 永久封禁恶意账号：
 * - 立即更新账户状态为 banned 且即时清空该账户全部 PostgreSQL & Redis Session；
 * - 历史公开内容保留但附带封禁标识；全量写入不可篡改 Moderation Log。
 */
export async function adminBanAccountPermanently(
  deps: { db: Database; redis: Redis; clock?: Clock },
  actor: ModerationActor,
  input: { targetIdentifier: string; reason: string; now?: Date }
): Promise<PermanentBanResult & { moderationLogPublicId: string }> {
  assertAdminRole(actor);
  const reason = assertNonEmptyReason(input.reason, "永久封禁账号");
  const now = input.now ?? (deps.clock ?? systemClock).now();
  const target = await resolveTargetAccount(deps.db, input.targetIdentifier);

  assertCanModerateAccount(actor, target.role, target.accountId);

  try {
    const banResult = await banAccountPermanently(deps, {
      accountId: target.accountId,
      now,
    });

    const moderationLogPublicId = await appendModerationLog(deps.db, {
      actorAccountId: actor.accountId,
      actorRole: "admin",
      action: "account_ban_permanent",
      targetType: "account",
      targetPublicId: banResult.accountPublicId,
      beforeState: banResult.previousStatus,
      afterState: `banned(revoked_sessions=${banResult.revokedSessions})`,
      reason,
      now,
    });

    return {
      ...banResult,
      moderationLogPublicId,
    };
  } catch (error) {
    rethrowMappedError(error);
  }
}
