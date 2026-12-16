import { and, desc, eq, ilike, inArray, isNull, ne, or } from "drizzle-orm";
import type Redis from "ioredis";
import {
  assertEmailDomainAllowed,
  evaluateEmailDomainAllowance,
  getAccountEmailContactForNotification,
  getAccountPreferences,
  getPublicAuthorsByIds,
  isSessionReauthenticated,
  resolveAccountIdByPublicId,
} from "@/modules/identity";
import {
  assertJurisdictionAllowed,
  assertRequiredLegalAcceptances,
} from "@/modules/legal";
import { createMailAdapter, type MailAdapter } from "@/shared/adapters";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { enqueueOutboxEvent } from "@/shared/outbox";
import {
  resolveDefaultEmailDispatchPort,
  type EmailDispatchPort,
} from "@/shared/ports/email-dispatch";
import { withPublicIdCollisionRetry } from "@/shared/public-id";
import {
  privateMerchantChannel,
  privateUserChannel,
  publishRealtimeEvent,
} from "@/shared/realtime";
import { getRedis } from "@/shared/redis";
import { generateOpaqueToken, hashSecretToken } from "@/shared/security";
import { MerchantError } from "./errors";
import {
  buildNaturalPersonFingerprintSet,
  getDefaultMerchantHmacKeyConfig,
  normalizeIdentityDocType,
  type MerchantHmacKeyConfig,
} from "./identity-hmac";
import {
  individualMerchantIdentities,
  merchantMemberInvitations,
  merchantMemberships,
  merchantOwnershipTransfers,
  merchants,
  merchantStatusHistory,
} from "./schema";

export type MerchantType = "individual" | "business";
export type MerchantOperatingStatus =
  | "pending_verification"
  | "verified"
  | "expired"
  | "withdrawn"
  | "suspended";
export type BusinessMerchantRole = "owner" | "trade_manager" | "editor";

export interface MerchantDeps {
  db: Database;
  redis?: Redis;
  mailAdapter?: MailAdapter;
  clock?: Clock;
  appUrl?: string;
  emailDispatchPort?: EmailDispatchPort | null;
  hmacKeyConfig?: MerchantHmacKeyConfig;
  maxBusinessPerAccount?: number;
}

export interface MerchantSummaryView {
  id: number;
  publicId: string;
  merchantType: MerchantType;
  operatingStatus: MerchantOperatingStatus;
  displayName: string;
  slug: string;
  bio: string;
  verificationCountryCode: string | null;
  registrationCountryCode: string | null;
  operatingCountryCode: string | null;
  publicWebsiteUrl: string | null;
  publicSupportUrl: string | null;
  publicContactInfo: string;
  showPublicContactInfo: boolean;
  badgeScope: string;
  verifiedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  viewerRole?: BusinessMerchantRole | null;
}

export interface MerchantMemberView {
  accountId: number;
  accountPublicId: string;
  username: string;
  displayName: string;
  role: BusinessMerchantRole;
  status: "active" | "revoked";
  createdAt: string;
  revokedAt: string | null;
}

function getAppUrl(deps: Pick<MerchantDeps, "appUrl">): string {
  return (deps.appUrl ?? process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

function normalizeSlug(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(cleaned)) {
    throw new MerchantError(
      "INVALID_MERCHANT_SLUG",
      400,
      "商家主页标识 slug 仅允许 3–63 位小写字母、数字或连字符，且须以字母或数字开头"
    );
  }
  return cleaned;
}

function toSummaryView(
  row: typeof merchants.$inferSelect,
  viewerRole?: BusinessMerchantRole | null
): MerchantSummaryView {
  return {
    id: row.id,
    publicId: row.publicId,
    merchantType: row.merchantType as MerchantType,
    operatingStatus: row.operatingStatus as MerchantOperatingStatus,
    displayName: row.displayName,
    slug: row.slug,
    bio: row.bio,
    verificationCountryCode: row.verificationCountryCode,
    registrationCountryCode: row.registrationCountryCode,
    operatingCountryCode: row.operatingCountryCode,
    publicWebsiteUrl: row.publicWebsiteUrl,
    publicSupportUrl: row.publicSupportUrl,
    publicContactInfo: row.showPublicContactInfo ? row.publicContactInfo : "",
    showPublicContactInfo: row.showPublicContactInfo,
    badgeScope: row.badgeScope,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    ...(viewerRole !== undefined ? { viewerRole } : {}),
  };
}

export async function getMerchantByPublicIdOrSlug(
  db: Database,
  idOrSlug: string
): Promise<typeof merchants.$inferSelect> {
  const key = idOrSlug.trim();
  const rows = await db
    .select()
    .from(merchants)
    .where(key.includes("-") ? eq(merchants.slug, key.toLowerCase()) : eq(merchants.publicId, key))
    .limit(1);

  if (rows[0]) {
    return rows[0];
  }
  const bySlug = await db
    .select()
    .from(merchants)
    .where(eq(merchants.slug, key.toLowerCase()))
    .limit(1);
  if (!bySlug[0]) {
    throw new MerchantError("MERCHANT_NOT_FOUND", 404, "对应商家主体不存在");
  }
  return bySlug[0];
}

export async function getActiveMembership(
  db: Database,
  merchantId: number,
  accountId: number
): Promise<typeof merchantMemberships.$inferSelect | null> {
  const rows = await db
    .select()
    .from(merchantMemberships)
    .where(
      and(
        eq(merchantMemberships.merchantId, merchantId),
        eq(merchantMemberships.accountId, accountId),
        eq(merchantMemberships.status, "active")
      )
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * 实时校验成员授权与角色范围（撤权立即阻断；Editor 永不放行交易角色）。
 */
export async function assertMerchantRole(
  db: Database,
  input: {
    merchantPublicIdOrSlug: string;
    accountId: number;
    allowedRoles: readonly BusinessMerchantRole[];
  }
): Promise<{
  merchant: typeof merchants.$inferSelect;
  membership: typeof merchantMemberships.$inferSelect;
}> {
  const merchant = await getMerchantByPublicIdOrSlug(db, input.merchantPublicIdOrSlug);
  const membership = await getActiveMembership(db, merchant.id, input.accountId);
  if (
    !membership ||
    !input.allowedRoles.includes(membership.role as BusinessMerchantRole)
  ) {
    throw new MerchantError(
      "MERCHANT_NOT_AUTHORIZED",
      403,
      "您当前不具备该商家的对应操作授权（Editor 角色不可访问或操作交易能力）"
    );
  }
  return { merchant, membership };
}

/**
 * 严格交易作用域权限守卫（仅 Owner / Trade Manager 放行，Editor 永久拒绝 403）。
 */
export async function assertMerchantTradeAccess(
  db: Database,
  merchantId: number,
  accountId: number
): Promise<{ role: "owner" | "trade_manager" }> {
  const membership = await getActiveMembership(db, merchantId, accountId);
  if (!membership || membership.role === "editor") {
    throw new MerchantError(
      "MERCHANT_NOT_AUTHORIZED",
      403,
      "仅有效企业 Owner 或 Trade Manager（或个人商家本人）具备交易操作权限，Editor 严禁访问交易"
    );
  }
  return { role: membership.role as "owner" | "trade_manager" };
}

export interface CreateMerchantDraftInput {
  accountId: number;
  merchantType: MerchantType;
  displayName: string;
  slug: string;
  bio?: string;
  registrationCountryCode?: string | null;
  operatingCountryCode?: string | null;
  legalName?: string;
  auxiliaryIpCountryCode?: string | null;
  // 个人商家自然人 1:1 核验信息
  identityCountryCode?: string | null;
  identityDocType?: string | null;
  identityNumber?: string | null;
  providerName?: string | null;
  providerSubjectToken?: string | null;
  providerReferenceId?: string | null;
}

/**
 * 创建个人或企业商家草稿（V2-T09）：
 * - 强制要求完成 `merchant_onboarding` 范围必要法律协议签署（409 LEGAL_ACCEPTANCE_REQUIRED）；
 * - 强制校验四类地区语义准入开关（403 JURISDICTION_RESTRICTED）；
 * - 个人商家使用 NFKC + 多版本 HMAC 1:1 去重并拦截 suspended_blocked 自然人换号重试。
 */
export async function createMerchantDraft(
  deps: MerchantDeps,
  input: CreateMerchantDraftInput
): Promise<MerchantSummaryView> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const displayName = input.displayName.trim();
  if (displayName.length < 2 || displayName.length > 100) {
    throw new MerchantError("INVALID_DISPLAY_NAME", 400, "商家展示名称长度须为 2 至 100 字符");
  }
  const slug = normalizeSlug(input.slug);

  // 1. 法律条款同意门禁
  await assertRequiredLegalAcceptances(
    deps.db,
    input.accountId,
    "merchant_onboarding",
    { clock }
  );

  // 2. 获取申报居住国家并验证地区准入开关
  const prefs = await getAccountPreferences(deps.db, input.accountId);
  const effectiveIdentityCountry = input.identityCountryCode?.trim().toUpperCase() || null;
  const effectiveRegCountry =
    input.registrationCountryCode?.trim().toUpperCase() ||
    prefs.residenceCountryCode ||
    effectiveIdentityCountry;

  await assertJurisdictionAllowed(deps.db, {
    capability:
      input.merchantType === "individual" ? "individual_merchant" : "business_merchant",
    accountResidenceCountryCode: prefs.residenceCountryCode,
    merchantRegistrationCountryCode: effectiveRegCountry,
    identityDocumentCountryCode: effectiveIdentityCountry,
    auxiliaryIpCountryCode: input.auxiliaryIpCountryCode ?? null,
  });

  // 3. 个人商家：HMAC 自然人去重与状态防绕过
  let fingerprintData: {
    activeVersion: number;
    activeDigest: string;
    allCandidateDigests: string[];
    countryCode: string;
    docType: string;
    providerName: string;
    providerSubjectToken: string | null;
    providerReferenceId: string | null;
  } | null = null;

  if (input.merchantType === "individual") {
    const idCountry =
      effectiveIdentityCountry ?? prefs.residenceCountryCode ?? effectiveRegCountry;
    if (!idCountry || !input.identityDocType || !input.identityNumber) {
      throw new MerchantError(
        "INDIVIDUAL_IDENTITY_REQUIRED",
        400,
        "个人商家入驻必须提供核验国家、证件类型与有效证件编号用于 1:1 自然人去重"
      );
    }
    const hmacConfig = deps.hmacKeyConfig ?? getDefaultMerchantHmacKeyConfig();
    const fpSet = buildNaturalPersonFingerprintSet(
      {
        countryCode: idCountry,
        idType: input.identityDocType,
        idNumber: input.identityNumber,
      },
      hmacConfig
    );
    const providerName = (input.providerName ?? "manual_hmac").trim().slice(0, 64) || "manual_hmac";
    const providerSubjectToken = input.providerSubjectToken?.trim() || null;

    // 检查是否已有该账号绑定的个人商家或同自然人历史记录
    const existingAccountIndividual = await deps.db
      .select({ merchantId: individualMerchantIdentities.merchantId, identityStatus: individualMerchantIdentities.identityStatus })
      .from(individualMerchantIdentities)
      .where(eq(individualMerchantIdentities.ownerAccountId, input.accountId))
      .limit(1);
    if (existingAccountIndividual[0]) {
      if (existingAccountIndividual[0].identityStatus === "suspended_blocked") {
        throw new MerchantError(
          "INDIVIDUAL_IDENTITY_SUSPENDED_BLOCKED",
          403,
          "该自然人主体因严重违规已被平台永久限制申请个人商家"
        );
      }
      throw new MerchantError(
        "INDIVIDUAL_MERCHANT_ALREADY_EXISTS",
        409,
        "每个自然人及关联账户最多仅允许拥有一个有效个人商家主体"
      );
    }

    const fpMatched = await deps.db
      .select({
        merchantId: individualMerchantIdentities.merchantId,
        identityStatus: individualMerchantIdentities.identityStatus,
      })
      .from(individualMerchantIdentities)
      .where(inArray(individualMerchantIdentities.naturalPersonFingerprintHash, fpSet.allCandidateDigests))
      .limit(1);
    if (fpMatched[0]) {
      if (fpMatched[0].identityStatus === "suspended_blocked") {
        throw new MerchantError(
          "INDIVIDUAL_IDENTITY_SUSPENDED_BLOCKED",
          403,
          "该自然人身份已被平台封禁限制，禁止通过切换账号重新申领个人商家"
        );
      }
      throw new MerchantError(
        "INDIVIDUAL_MERCHANT_ALREADY_EXISTS",
        409,
        "该自然人身份已关联有效个人商家（严格遵循自然人 1:1 上限）"
      );
    }

    if (providerSubjectToken) {
      const subjectMatched = await deps.db
        .select({
          merchantId: individualMerchantIdentities.merchantId,
          identityStatus: individualMerchantIdentities.identityStatus,
        })
        .from(individualMerchantIdentities)
        .where(
          and(
            eq(individualMerchantIdentities.providerName, providerName),
            eq(individualMerchantIdentities.providerSubjectToken, providerSubjectToken)
          )
        )
        .limit(1);
      if (subjectMatched[0]) {
        throw new MerchantError(
          subjectMatched[0].identityStatus === "suspended_blocked"
            ? "INDIVIDUAL_IDENTITY_SUSPENDED_BLOCKED"
            : "INDIVIDUAL_MERCHANT_ALREADY_EXISTS",
          subjectMatched[0].identityStatus === "suspended_blocked" ? 403 : 409,
          "该认证服务商自然人主体令牌已关联平台个人商家"
        );
      }
    }

    fingerprintData = {
      activeVersion: fpSet.activeVersion,
      activeDigest: fpSet.activeDigest,
      allCandidateDigests: fpSet.allCandidateDigests,
      countryCode: idCountry,
      docType: normalizeIdentityDocType(input.identityDocType),
      providerName,
      providerSubjectToken,
      providerReferenceId: input.providerReferenceId?.trim() || null,
    };
  } else {
    // 企业商家上限检查
    const maxBiz =
      deps.maxBusinessPerAccount ?? getEnv().MERCHANT_MAX_BUSINESS_PER_ACCOUNT;
    const activeBizRows = await deps.db
      .select({ merchantId: merchantMemberships.merchantId })
      .from(merchantMemberships)
      .innerJoin(merchants, eq(merchants.id, merchantMemberships.merchantId))
      .where(
        and(
          eq(merchantMemberships.accountId, input.accountId),
          eq(merchantMemberships.status, "active"),
          eq(merchants.merchantType, "business")
        )
      );
    if (activeBizRows.length >= maxBiz) {
      throw new MerchantError(
        "MERCHANT_LIMIT_REACHED",
        409,
        `您当前有效关联的企业商家数量已达到平台配置上限（${maxBiz} 家）`
      );
    }
  }

  try {
    return await deps.db.transaction(async (tx) => {
      const slugExists = await tx
        .select({ id: merchants.id })
        .from(merchants)
        .where(eq(merchants.slug, slug))
        .limit(1);
      if (slugExists[0]) {
        throw new MerchantError("MERCHANT_SLUG_TAKEN", 409, "该商家主页标识 slug 已被占用");
      }

      const merchantRow = await withPublicIdCollisionRetry(async (publicId) => {
        const inserted = await tx
          .insert(merchants)
          .values({
            publicId,
            merchantType: input.merchantType,
            operatingStatus: "pending_verification",
            displayName,
            slug,
            bio: (input.bio ?? "").trim().slice(0, 2000),
            verificationCountryCode: fingerprintData?.countryCode ?? effectiveIdentityCountry,
            registrationCountryCode: effectiveRegCountry ?? null,
            operatingCountryCode:
              input.operatingCountryCode?.trim().toUpperCase() ?? effectiveRegCountry ?? null,
            legalName: (input.legalName ?? "").trim().slice(0, 160),
            badgeScope: "none",
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        return inserted[0]!;
      });

      if (fingerprintData) {
        await tx.insert(individualMerchantIdentities).values({
          merchantId: merchantRow.id,
          ownerAccountId: input.accountId,
          naturalPersonFingerprintHash: fingerprintData.activeDigest,
          hmacKeyVersion: fingerprintData.activeVersion,
          identityCountryCode: fingerprintData.countryCode,
          identityDocType: fingerprintData.docType,
          providerName: fingerprintData.providerName,
          providerSubjectToken: fingerprintData.providerSubjectToken,
          providerReferenceId: fingerprintData.providerReferenceId,
          identityStatus: "active",
          createdAt: now,
          updatedAt: now,
        });
      }

      await tx.insert(merchantMemberships).values({
        merchantId: merchantRow.id,
        accountId: input.accountId,
        role: "owner",
        status: "active",
        createdAt: now,
        updatedAt: now,
      });

      await withPublicIdCollisionRetry(async (histPublicId) => {
        await tx.insert(merchantStatusHistory).values({
          publicId: histPublicId,
          merchantId: merchantRow.id,
          fromStatus: null,
          toStatus: "pending_verification",
          actorAccountId: input.accountId,
          reason: `创建${input.merchantType === "individual" ? "个人" : "企业"}商家主体草稿`,
          createdAt: now,
        });
      });

      return toSummaryView(merchantRow, "owner");
    });
  } catch (err) {
    if (err instanceof MerchantError) throw err;
    const code = (err as { code?: string; cause?: { code?: string } })?.code ??
      (err as { cause?: { code?: string } })?.cause?.code;
    if (code === "23505") {
      throw new MerchantError(
        "MERCHANT_CONFLICT",
        409,
        "商家标识或唯一身份核验摘要已存在冲突"
      );
    }
    throw err;
  }
}

export async function listMyMerchants(
  db: Database,
  accountId: number
): Promise<MerchantSummaryView[]> {
  const rows = await db
    .select({
      merchant: merchants,
      role: merchantMemberships.role,
    })
    .from(merchantMemberships)
    .innerJoin(merchants, eq(merchants.id, merchantMemberships.merchantId))
    .where(
      and(
        eq(merchantMemberships.accountId, accountId),
        eq(merchantMemberships.status, "active")
      )
    )
    .orderBy(desc(merchants.createdAt));

  return rows.map((r) => toSummaryView(r.merchant, r.role as BusinessMerchantRole));
}

export async function updateMerchantPublicProfile(
  deps: MerchantDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    displayName?: string;
    bio?: string;
    publicWebsiteUrl?: string | null;
    publicSupportUrl?: string | null;
    publicContactInfo?: string;
    showPublicContactInfo?: boolean;
  }
): Promise<MerchantSummaryView> {
  const { merchant, membership } = await assertMerchantRole(deps.db, {
    merchantPublicIdOrSlug: input.merchantPublicIdOrSlug,
    accountId: input.actorAccountId,
    allowedRoles: ["owner", "editor"],
  });

  const now = (deps.clock ?? systemClock).now();
  const nextDisplayName =
    input.displayName !== undefined ? input.displayName.trim() : merchant.displayName;
  if (nextDisplayName.length < 2 || nextDisplayName.length > 100) {
    throw new MerchantError("INVALID_DISPLAY_NAME", 400, "商家展示名称长度须为 2 至 100 字符");
  }

  const updated = await deps.db
    .update(merchants)
    .set({
      displayName: nextDisplayName,
      bio: input.bio !== undefined ? input.bio.trim().slice(0, 2000) : merchant.bio,
      publicWebsiteUrl:
        input.publicWebsiteUrl !== undefined
          ? input.publicWebsiteUrl?.trim() || null
          : merchant.publicWebsiteUrl,
      publicSupportUrl:
        input.publicSupportUrl !== undefined
          ? input.publicSupportUrl?.trim() || null
          : merchant.publicSupportUrl,
      publicContactInfo:
        input.publicContactInfo !== undefined
          ? input.publicContactInfo.trim().slice(0, 500)
          : merchant.publicContactInfo,
      showPublicContactInfo:
        input.showPublicContactInfo !== undefined
          ? input.showPublicContactInfo
          : merchant.showPublicContactInfo,
      updatedAt: now,
    })
    .where(eq(merchants.id, merchant.id))
    .returning();

  const view = toSummaryView(updated[0]!, membership.role as BusinessMerchantRole);
  await publishRealtimeEvent(
    [privateMerchantChannel(merchant.id), privateUserChannel(input.actorAccountId)],
    "merchant.updated",
    "merchant",
    {
      merchantPublicId: merchant.publicId,
      action: "profile_updated",
    },
    deps.redis
  );

  return view;
}

export async function listMerchantMembers(
  db: Database,
  merchantPublicIdOrSlug: string,
  actorAccountId: number
): Promise<MerchantMemberView[]> {
  const { merchant } = await assertMerchantRole(db, {
    merchantPublicIdOrSlug,
    accountId: actorAccountId,
    allowedRoles: ["owner", "trade_manager", "editor"],
  });

  const rows = await db
    .select()
    .from(merchantMemberships)
    .where(eq(merchantMemberships.merchantId, merchant.id));

  const authorMap = await getPublicAuthorsByIds(
    db,
    rows.map((r) => r.accountId)
  );

  return rows.map((row) => {
    const author = authorMap.get(row.accountId);
    return {
      accountId: row.accountId,
      accountPublicId: author?.publicId ?? "",
      username: author?.username ?? "已注销用户",
      displayName: author?.displayName ?? "已注销用户",
      role: row.role as BusinessMerchantRole,
      status: row.status as "active" | "revoked",
      createdAt: row.createdAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    };
  });
}

export async function inviteMerchantMember(
  deps: MerchantDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    actorUsername: string;
    invitedEmail: string;
    role: "trade_manager" | "editor";
  }
): Promise<{ invitationPublicId: string; invitedEmailMasked: string; expiresAt: string }> {
  const { merchant } = await assertMerchantRole(deps.db, {
    merchantPublicIdOrSlug: input.merchantPublicIdOrSlug,
    accountId: input.actorAccountId,
    allowedRoles: ["owner"],
  });

  if (merchant.merchantType !== "business") {
    throw new MerchantError(
      "INDIVIDUAL_MERCHANT_NO_TEAM",
      400,
      "个人商家严格绑定单一自然人，不支持团队邀请或代理授权"
    );
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const invitedEmailLower = input.invitedEmail.trim().toLowerCase();
  // 中央邮箱白名单前置强制拦截（不可绕过）
  await assertEmailDomainAllowed(
    { db: deps.db, redis: deps.redis ?? getRedis(), clock },
    invitedEmailLower,
    { expectEmailAddress: true }
  );

  const rawToken = generateOpaqueToken(24);
  const tokenHash = hashSecretToken(rawToken);
  const expiresAt = new Date(now.getTime() + 72 * 60 * 60 * 1000);

  const invRow = await withPublicIdCollisionRetry(async (publicId) => {
    const inserted = await deps.db
      .insert(merchantMemberInvitations)
      .values({
        publicId,
        merchantId: merchant.id,
        invitedEmailLower,
        role: input.role,
        invitedByAccountId: input.actorAccountId,
        tokenHash,
        expiresAt,
        createdAt: now,
      })
      .returning();
    return inserted[0]!;
  });

  const dispatchPort =
    deps.emailDispatchPort ??
    resolveDefaultEmailDispatchPort({
      db: deps.db,
      redis: deps.redis,
      clock,
      appUrl: getAppUrl(deps),
      mailAdapter: deps.mailAdapter ?? createMailAdapter(getEnv()),
    });

  if (dispatchPort) {
    const inviteAcceptUrl = `${getAppUrl(deps)}/merchants/${encodeURIComponent(merchant.slug)}/manage?inviteToken=${encodeURIComponent(rawToken)}`;
    await dispatchPort.sendTemplatedEmailNow({
      eventType: "merchant.member.invited.v1",
      to: invitedEmailLower,
      idempotencyKey: `merch-inv:${invRow.publicId}`,
      variables: {
        merchantDisplayName: merchant.displayName,
        assignedRole: input.role,
        inviterUsername: input.actorUsername,
        inviteAcceptUrl,
        expiresAtFormatted: expiresAt.toISOString(),
      },
    });
  }

  return {
    invitationPublicId: invRow.publicId,
    invitedEmailMasked: invitedEmailLower.replace(/^(.{2}).*(@.*)$/, "$1***$2"),
    expiresAt: expiresAt.toISOString(),
  };
}

export async function acceptMerchantMemberInvite(
  deps: MerchantDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    rawToken: string;
  }
): Promise<{ merchantPublicId: string; role: BusinessMerchantRole }> {
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const contact = await getAccountEmailContactForNotification(deps.db, input.actorAccountId);
  const actorEmailLower = contact?.email?.trim().toLowerCase() ?? null;
  if (!actorEmailLower || !contact) {
    throw new MerchantError("EMAIL_REQUIRED", 400, "接受企业团队邀请前须具备有效已验证邮箱");
  }

  const merchant = await getMerchantByPublicIdOrSlug(deps.db, input.merchantPublicIdOrSlug);
  if (merchant.merchantType !== "business") {
    throw new MerchantError("INDIVIDUAL_MERCHANT_NO_TEAM", 400, "个人商家不支持团队成员");
  }

  const tokenHash = hashSecretToken(input.rawToken.trim());

  const accepted = await deps.db.transaction(async (tx) => {
    const invRows = await tx
      .select()
      .from(merchantMemberInvitations)
      .where(
        and(
          eq(merchantMemberInvitations.merchantId, merchant.id),
          eq(merchantMemberInvitations.tokenHash, tokenHash),
          isNull(merchantMemberInvitations.acceptedAt),
          isNull(merchantMemberInvitations.revokedAt)
        )
      )
      .for("update")
      .limit(1);

    const inv = invRows[0];
    if (!inv || inv.expiresAt.getTime() <= now.getTime()) {
      throw new MerchantError("INVALID_OR_EXPIRED_INVITE", 400, "企业商家团队邀请链接无效或已过期");
    }
    if (inv.invitedEmailLower !== actorEmailLower) {
      throw new MerchantError(
        "INVITE_EMAIL_MISMATCH",
        403,
        "当前登录账户的邮箱与受邀邮箱不一致，无法代为接受团队邀请"
      );
    }

    await tx
      .update(merchantMemberInvitations)
      .set({
        acceptedAt: now,
        acceptedByAccountId: input.actorAccountId,
      })
      .where(eq(merchantMemberInvitations.id, inv.id));

    await tx
      .insert(merchantMemberships)
      .values({
        merchantId: merchant.id,
        accountId: input.actorAccountId,
        role: inv.role,
        status: "active",
        invitedByAccountId: inv.invitedByAccountId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [merchantMemberships.merchantId, merchantMemberships.accountId],
        set: {
          role: inv.role,
          status: "active",
          revokedAt: null,
          invitedByAccountId: inv.invitedByAccountId,
          updatedAt: now,
        },
      });

    // 发信通知邀请方（#21，仅在邀请人邮箱仍在白名单时）
    const inviterContact = await getAccountEmailContactForNotification(
      deps.db,
      inv.invitedByAccountId
    );
    const inviterEmail = inviterContact?.email?.trim().toLowerCase();
    if (inviterEmail) {
      const allowed = await evaluateEmailDomainAllowance(
        { db: deps.db, redis: deps.redis ?? getRedis(), clock },
        inviterEmail,
        { expectEmailAddress: true }
      );
      if (allowed.allowed) {
        await enqueueOutboxEvent(tx, {
          eventType: "merchant.member.invite_accepted.v1",
          idempotencyKey: `merch-inv-acc:${inv.publicId}`,
          payload: {
            eventType: "merchant.member.invite_accepted.v1",
            idempotencyKey: `merch-inv-acc:${inv.publicId}`,
            to: inviterEmail,
            recipientAccountId: inv.invitedByAccountId,
            locale: inviterContact?.locale ?? "zh-CN",
            timeZone: inviterContact?.timeZone ?? "UTC",
            variables: {
              merchantDisplayName: merchant.displayName,
              memberUsername: contact.username,
              assignedRole: inv.role,
              acceptedAtFormatted: now.toISOString(),
            },
          },
          clock,
        });
      }
    }

    return { role: inv.role as BusinessMerchantRole };
  });

  await publishRealtimeEvent(
    [privateMerchantChannel(merchant.id), privateUserChannel(input.actorAccountId)],
    "merchant.updated",
    "merchant",
    {
      merchantPublicId: merchant.publicId,
      action: "member_joined",
      role: accepted.role,
    },
    deps.redis
  );

  return {
    merchantPublicId: merchant.publicId,
    role: accepted.role,
  };
}

export async function updateMerchantMemberRole(
  deps: MerchantDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    targetAccountPublicId: string;
    nextRole: "trade_manager" | "editor";
  }
): Promise<{ accountPublicId: string; role: BusinessMerchantRole }> {
  const { merchant } = await assertMerchantRole(deps.db, {
    merchantPublicIdOrSlug: input.merchantPublicIdOrSlug,
    accountId: input.actorAccountId,
    allowedRoles: ["owner"],
  });
  if (merchant.merchantType !== "business") {
    throw new MerchantError("INDIVIDUAL_MERCHANT_NO_TEAM", 400, "个人商家不支持成员角色管理");
  }

  const targetAccountId = await resolveAccountIdByPublicId(
    deps.db,
    input.targetAccountPublicId
  );
  if (!targetAccountId) {
    throw new MerchantError("MEMBER_NOT_FOUND", 404, "目标成员账号不存在");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  const previousRole = await deps.db.transaction(async (tx) => {
    const activeMembers = await tx
      .select()
      .from(merchantMemberships)
      .where(
        and(
          eq(merchantMemberships.merchantId, merchant.id),
          eq(merchantMemberships.status, "active")
        )
      )
      .for("update");

    const target = activeMembers.find((m) => m.accountId === targetAccountId);
    if (!target) {
      throw new MerchantError("MEMBER_NOT_FOUND", 404, "目标成员当前未处于有效团队授权状态");
    }

    if (target.role === "owner") {
      const otherOwners = activeMembers.filter(
        (m) => m.role === "owner" && m.accountId !== targetAccountId
      );
      if (otherOwners.length === 0) {
        throw new MerchantError(
          "LAST_MERCHANT_OWNER_REQUIRED",
          409,
          "企业商家必须至少保留一名有效 Owner；如需交接请走原子所有权转移流程"
        );
      }
    }

    await tx
      .update(merchantMemberships)
      .set({ role: input.nextRole, updatedAt: now })
      .where(eq(merchantMemberships.id, target.id));

    return target.role as BusinessMerchantRole;
  });

  const targetContact = await getAccountEmailContactForNotification(deps.db, targetAccountId);
  const targetEmail = targetContact?.email?.trim().toLowerCase();
  if (targetEmail && targetContact) {
    const allowed = await evaluateEmailDomainAllowance(
      { db: deps.db, redis: deps.redis ?? getRedis(), clock },
      targetEmail,
      { expectEmailAddress: true }
    );
    if (allowed.allowed) {
      await enqueueOutboxEvent(deps.db, {
        eventType: "merchant.member.role_changed.v1",
        idempotencyKey: `merch-role:${merchant.publicId}:${targetAccountId}:${now.getTime()}`,
        payload: {
          eventType: "merchant.member.role_changed.v1",
          idempotencyKey: `merch-role:${merchant.publicId}:${targetAccountId}:${now.getTime()}`,
          to: targetEmail,
          recipientAccountId: targetAccountId,
          locale: targetContact.locale,
          timeZone: targetContact.timeZone,
          variables: {
            merchantDisplayName: merchant.displayName,
            memberUsername: targetContact.username,
            previousRole,
            nextRole: input.nextRole,
            changedAtFormatted: now.toISOString(),
          },
        },
        clock,
      });
    }
  }

  await publishRealtimeEvent(
    [privateMerchantChannel(merchant.id), privateUserChannel(targetAccountId)],
    "merchant.updated",
    "merchant",
    {
      merchantPublicId: merchant.publicId,
      action: "member_role_changed",
      accountPublicId: input.targetAccountPublicId,
      role: input.nextRole,
    },
    deps.redis
  );

  return {
    accountPublicId: input.targetAccountPublicId,
    role: input.nextRole,
  };
}

export async function revokeMerchantMember(
  deps: MerchantDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    targetAccountPublicId: string;
  }
): Promise<{ accountPublicId: string; revoked: true }> {
  const { merchant } = await assertMerchantRole(deps.db, {
    merchantPublicIdOrSlug: input.merchantPublicIdOrSlug,
    accountId: input.actorAccountId,
    allowedRoles: ["owner"],
  });
  if (merchant.merchantType !== "business") {
    throw new MerchantError("INDIVIDUAL_MERCHANT_NO_TEAM", 400, "个人商家不支持撤销团队成员");
  }

  const targetAccountId = await resolveAccountIdByPublicId(
    deps.db,
    input.targetAccountPublicId
  );
  if (!targetAccountId) {
    throw new MerchantError("MEMBER_NOT_FOUND", 404, "目标成员账号不存在");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  await deps.db.transaction(async (tx) => {
    const activeMembers = await tx
      .select()
      .from(merchantMemberships)
      .where(
        and(
          eq(merchantMemberships.merchantId, merchant.id),
          eq(merchantMemberships.status, "active")
        )
      )
      .for("update");

    const target = activeMembers.find((m) => m.accountId === targetAccountId);
    if (!target) {
      throw new MerchantError("MEMBER_NOT_FOUND", 404, "该成员已被撤权或不在团队中");
    }

    if (target.role === "owner") {
      const otherOwners = activeMembers.filter(
        (m) => m.role === "owner" && m.accountId !== targetAccountId
      );
      if (otherOwners.length === 0) {
        throw new MerchantError(
          "LAST_MERCHANT_OWNER_REQUIRED",
          409,
          "企业商家必须至少保留一名有效 Owner，严禁直接移除唯一在任 Owner"
        );
      }
    }

    await tx
      .update(merchantMemberships)
      .set({
        status: "revoked",
        revokedAt: now,
        updatedAt: now,
      })
      .where(eq(merchantMemberships.id, target.id));
  });

  // 撤权通知（#23，不含未授权交易细节）
  const targetContact = await getAccountEmailContactForNotification(deps.db, targetAccountId);
  const targetEmail = targetContact?.email?.trim().toLowerCase();
  if (targetEmail && targetContact) {
    const allowed = await evaluateEmailDomainAllowance(
      { db: deps.db, redis: deps.redis ?? getRedis(), clock },
      targetEmail,
      { expectEmailAddress: true }
    );
    if (allowed.allowed) {
      await enqueueOutboxEvent(deps.db, {
        eventType: "merchant.member.revoked.v1",
        idempotencyKey: `merch-revoke:${merchant.publicId}:${targetAccountId}:${now.getTime()}`,
        payload: {
          eventType: "merchant.member.revoked.v1",
          idempotencyKey: `merch-revoke:${merchant.publicId}:${targetAccountId}:${now.getTime()}`,
          to: targetEmail,
          recipientAccountId: targetAccountId,
          locale: targetContact.locale,
          timeZone: targetContact.timeZone,
          variables: {
            merchantDisplayName: merchant.displayName,
            revokedAtFormatted: now.toISOString(),
          },
        },
        clock,
      });
    }
  }

  await publishRealtimeEvent(
    [privateMerchantChannel(merchant.id), privateUserChannel(targetAccountId)],
    "merchant.updated",
    "merchant",
    {
      merchantPublicId: merchant.publicId,
      action: "member_revoked",
      accountPublicId: input.targetAccountPublicId,
    },
    deps.redis
  );

  return {
    accountPublicId: input.targetAccountPublicId,
    revoked: true,
  };
}

/**
 * 发起两阶段企业 Owner 所有权转移（强制当前 Owner 完成重认证；路径 A 发信 #24）。
 */
export async function initiateOwnershipTransfer(
  deps: MerchantDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    actorSessionPublicId: string;
    targetAccountPublicId: string;
    downgradePreviousOwnerTo?: "trade_manager" | "revoked";
  }
): Promise<{ transferPublicId: string; expiresAt: string }> {
  const reauthed = await isSessionReauthenticated(
    { redis: deps.redis ?? getRedis() },
    input.actorSessionPublicId
  );
  if (!reauthed) {
    throw new MerchantError("REAUTH_REQUIRED", 403, "发起 Owner 所有权转移前须完成身份重验证");
  }

  const { merchant } = await assertMerchantRole(deps.db, {
    merchantPublicIdOrSlug: input.merchantPublicIdOrSlug,
    accountId: input.actorAccountId,
    allowedRoles: ["owner"],
  });
  if (merchant.merchantType !== "business") {
    throw new MerchantError("INDIVIDUAL_MERCHANT_IMMUTABLE", 400, "个人商家身份不可转让");
  }

  const targetAccountId = await resolveAccountIdByPublicId(
    deps.db,
    input.targetAccountPublicId
  );
  if (!targetAccountId || targetAccountId === input.actorAccountId) {
    throw new MerchantError("INVALID_TRANSFER_TARGET", 400, "接收 Owner 的目标成员账号无效");
  }

  const targetMembership = await getActiveMembership(deps.db, merchant.id, targetAccountId);
  if (!targetMembership) {
    throw new MerchantError(
      "TARGET_NOT_ACTIVE_MEMBER",
      400,
      "新 Owner 接收方必须已经是该企业商家的有效活跃成员"
    );
  }

  const [actorContact, targetContact] = await Promise.all([
    getAccountEmailContactForNotification(deps.db, input.actorAccountId),
    getAccountEmailContactForNotification(deps.db, targetAccountId),
  ]);
  const targetEmail = targetContact?.email?.trim().toLowerCase() ?? null;
  if (!targetEmail || !targetContact) {
    throw new MerchantError("EMAIL_REQUIRED", 400, "目标成员缺少有效的允许域名邮箱");
  }

  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  await assertEmailDomainAllowed(
    { db: deps.db, redis: deps.redis ?? getRedis(), clock },
    targetEmail,
    { expectEmailAddress: true }
  );

  const rawToken = generateOpaqueToken(24);
  const tokenHash = hashSecretToken(rawToken);
  const expiresAt = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const downgradeTo = input.downgradePreviousOwnerTo ?? "trade_manager";

  const transferRow = await withPublicIdCollisionRetry(async (publicId) => {
    const inserted = await deps.db
      .insert(merchantOwnershipTransfers)
      .values({
        publicId,
        merchantId: merchant.id,
        fromOwnerAccountId: input.actorAccountId,
        toMemberAccountId: targetAccountId,
        downgradePreviousOwnerTo: downgradeTo,
        tokenHash,
        status: "pending",
        expiresAt,
        createdAt: now,
      })
      .returning();
    return inserted[0]!;
  });

  const dispatchPort =
    deps.emailDispatchPort ??
    resolveDefaultEmailDispatchPort({
      db: deps.db,
      redis: deps.redis,
      clock,
      appUrl: getAppUrl(deps),
      mailAdapter: deps.mailAdapter ?? createMailAdapter(getEnv()),
    });

  if (dispatchPort) {
    const transferAcceptUrl = `${getAppUrl(deps)}/merchants/${encodeURIComponent(merchant.slug)}/manage?transferToken=${encodeURIComponent(rawToken)}`;
    await dispatchPort.sendTemplatedEmailNow({
      eventType: "merchant.ownership_transfer.invited.v1",
      to: targetEmail,
      recipientAccountId: targetAccountId,
      locale: targetContact.locale,
      timeZone: targetContact.timeZone,
      idempotencyKey: `merch-transfer:${transferRow.publicId}`,
      variables: {
        merchantDisplayName: merchant.displayName,
        currentOwnerUsername: actorContact?.username ?? "Owner",
        transferAcceptUrl,
        expiresAtFormatted: expiresAt.toISOString(),
      },
    });
  }

  return {
    transferPublicId: transferRow.publicId,
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * 接收方重认证接受 Owner 转移：
 * 在同一事务加行锁原子升级新 Owner，并同步将原 Owner 降级或移出，立刻切断旧 Owner 越权窗口。
 */
export async function acceptOwnershipTransfer(
  deps: MerchantDeps,
  input: {
    merchantPublicIdOrSlug: string;
    actorAccountId: number;
    actorSessionPublicId: string;
    rawToken: string;
  }
): Promise<{
  merchantPublicId: string;
  newOwnerAccountId: number;
  previousOwnerDowngradedTo: string;
}> {
  const reauthed = await isSessionReauthenticated(
    { redis: deps.redis ?? getRedis() },
    input.actorSessionPublicId
  );
  if (!reauthed) {
    throw new MerchantError("REAUTH_REQUIRED", 403, "接收 Owner 所有权前须完成身份重验证");
  }

  const merchant = await getMerchantByPublicIdOrSlug(deps.db, input.merchantPublicIdOrSlug);
  const clock = deps.clock ?? systemClock;
  const now = clock.now();
  const tokenHash = hashSecretToken(input.rawToken.trim());

  const txResult = await deps.db.transaction(async (tx) => {
    const tRows = await tx
      .select()
      .from(merchantOwnershipTransfers)
      .where(
        and(
          eq(merchantOwnershipTransfers.merchantId, merchant.id),
          eq(merchantOwnershipTransfers.tokenHash, tokenHash),
          eq(merchantOwnershipTransfers.status, "pending")
        )
      )
      .for("update")
      .limit(1);

    const transfer = tRows[0];
    if (!transfer || transfer.expiresAt.getTime() <= now.getTime()) {
      throw new MerchantError("INVALID_OR_EXPIRED_TRANSFER", 400, "Owner 转移链接无效或已过期");
    }
    if (transfer.toMemberAccountId !== input.actorAccountId) {
      throw new MerchantError("TRANSFER_TARGET_MISMATCH", 403, "仅指定接收成员本人可接受所有权转移");
    }

    const activeMembers = await tx
      .select()
      .from(merchantMemberships)
      .where(
        and(
          eq(merchantMemberships.merchantId, merchant.id),
          eq(merchantMemberships.status, "active")
        )
      )
      .for("update");

    const targetMem = activeMembers.find((m) => m.accountId === transfer.toMemberAccountId);
    const oldOwnerMem = activeMembers.find(
      (m) => m.accountId === transfer.fromOwnerAccountId && m.role === "owner"
    );
    if (!targetMem || !oldOwnerMem) {
      throw new MerchantError("TRANSFER_MEMBERSHIP_INVALID", 409, "双方当前商家成员关系已失效，无法完成转移");
    }

    // 1. 升级新 Owner
    await tx
      .update(merchantMemberships)
      .set({ role: "owner", updatedAt: now })
      .where(eq(merchantMemberships.id, targetMem.id));

    // 2. 原子降级或撤销旧 Owner
    const downgradeTo = transfer.downgradePreviousOwnerTo === "revoked" ? "revoked" : "trade_manager";
    if (downgradeTo === "revoked") {
      await tx
        .update(merchantMemberships)
        .set({ status: "revoked", revokedAt: now, updatedAt: now })
        .where(eq(merchantMemberships.id, oldOwnerMem.id));
    } else {
      await tx
        .update(merchantMemberships)
        .set({ role: "trade_manager", updatedAt: now })
        .where(eq(merchantMemberships.id, oldOwnerMem.id));
    }

    // 3. 完成转移单 + 不可篡改审计历史
    await tx
      .update(merchantOwnershipTransfers)
      .set({ status: "accepted", completedAt: now })
      .where(eq(merchantOwnershipTransfers.id, transfer.id));

    await withPublicIdCollisionRetry(async (histPublicId) => {
      await tx.insert(merchantStatusHistory).values({
        publicId: histPublicId,
        merchantId: merchant.id,
        fromStatus: merchant.operatingStatus,
        toStatus: merchant.operatingStatus,
        actorAccountId: input.actorAccountId,
        reason: `Owner 所有权由账号#${transfer.fromOwnerAccountId} 原子转移至账号#${transfer.toMemberAccountId}，原 Owner 降级为 ${downgradeTo}`,
        createdAt: now,
      });
    });

    return {
      transferPublicId: transfer.publicId,
      fromOwnerAccountId: transfer.fromOwnerAccountId,
      toMemberAccountId: transfer.toMemberAccountId,
      downgradeTo,
    };
  });

  // 通知双方（#25）
  const [oldContact, newContact] = await Promise.all([
    getAccountEmailContactForNotification(deps.db, txResult.fromOwnerAccountId),
    getAccountEmailContactForNotification(deps.db, txResult.toMemberAccountId),
  ]);
  for (const contact of [oldContact, newContact]) {
    const to = contact?.email?.trim().toLowerCase();
    if (!to || !contact) continue;
    const allowed = await evaluateEmailDomainAllowance(
      { db: deps.db, redis: deps.redis ?? getRedis(), clock },
      to,
      { expectEmailAddress: true }
    );
    if (!allowed.allowed) continue;
    await enqueueOutboxEvent(deps.db, {
      eventType: "merchant.ownership_transfer.completed.v1",
      idempotencyKey: `merch-transfer-done:${txResult.transferPublicId}:${contact.accountId}`,
      payload: {
        eventType: "merchant.ownership_transfer.completed.v1",
        idempotencyKey: `merch-transfer-done:${txResult.transferPublicId}:${contact.accountId}`,
        to,
        recipientAccountId: contact.accountId,
        locale: contact.locale,
        timeZone: contact.timeZone,
        variables: {
          merchantDisplayName: merchant.displayName,
          previousOwnerUsername: oldContact?.username ?? "prevOwner",
          newOwnerUsername: newContact?.username ?? "newOwner",
          completedAtFormatted: now.toISOString(),
        },
      },
      clock,
    });
  }

  await publishRealtimeEvent(
    [
      privateMerchantChannel(merchant.id),
      privateUserChannel(txResult.fromOwnerAccountId),
      privateUserChannel(txResult.toMemberAccountId),
    ],
    "merchant.updated",
    "merchant",
    {
      merchantPublicId: merchant.publicId,
      action: "ownership_transferred",
      newOwnerAccountId: txResult.toMemberAccountId,
    },
    deps.redis
  );

  return {
    merchantPublicId: merchant.publicId,
    newOwnerAccountId: txResult.toMemberAccountId,
    previousOwnerDowngradedTo: txResult.downgradeTo,
  };
}

/**
 * 唯一活跃企业 Owner 自助注销拦截（V2-T09）：
 * - 若该账号仅拥有个人商家或非唯一 Owner，不被拦截（个人商家按个体隐私规则停用/处理）；
 * - 若为任一未退出（non-withdrawn）企业商家的唯一活跃 Owner，抛出 409 LAST_MERCHANT_OWNER_CANNOT_DELETE。
 */
export async function assertNoSoleOwnedBusinessMerchant(
  db: Database,
  accountId: number
): Promise<void> {
  const ownerMemberships = await db
    .select({
      merchantId: merchantMemberships.merchantId,
      merchantPublicId: merchants.publicId,
      displayName: merchants.displayName,
    })
    .from(merchantMemberships)
    .innerJoin(merchants, eq(merchants.id, merchantMemberships.merchantId))
    .where(
      and(
        eq(merchantMemberships.accountId, accountId),
        eq(merchantMemberships.status, "active"),
        eq(merchantMemberships.role, "owner"),
        eq(merchants.merchantType, "business"),
        ne(merchants.operatingStatus, "withdrawn")
      )
    );

  for (const owned of ownerMemberships) {
    const otherOwners = await db
      .select({ id: merchantMemberships.id })
      .from(merchantMemberships)
      .where(
        and(
          eq(merchantMemberships.merchantId, owned.merchantId),
          eq(merchantMemberships.status, "active"),
          eq(merchantMemberships.role, "owner"),
          ne(merchantMemberships.accountId, accountId)
        )
      )
      .limit(1);

    if (otherOwners.length === 0) {
      throw new MerchantError(
        "LAST_MERCHANT_OWNER_CANNOT_DELETE",
        409,
        `您当前仍为企业商家「${owned.displayName}」的唯一在任 Owner，注销账号前请先转移 Owner 所有权或使该商家退出经营`,
        { merchantPublicId: owned.merchantPublicId }
      );
    }
  }
}

/**
 * 最后一名 Owner 永久失联后的 Admin 受控恢复接口（V2-T09）：
 * 仅允许 Admin 执行；指定新 Owner 并可选移除失联 Owner，强制记录不可篡改历史。
 */
export async function adminRecoverLastMerchantOwner(
  deps: MerchantDeps,
  input: {
    merchantPublicIdOrSlug: string;
    adminAccountId: number;
    newOwnerAccountPublicId: string;
    revokeLostOwnerAccountPublicId?: string | null;
    reason: string;
  }
): Promise<{
  merchantPublicId: string;
  newOwnerAccountId: number;
  revokedOwnerAccountId: number | null;
}> {
  const merchant = await getMerchantByPublicIdOrSlug(deps.db, input.merchantPublicIdOrSlug);
  if (merchant.merchantType !== "business") {
    throw new MerchantError("INDIVIDUAL_MERCHANT_IMMUTABLE", 400, "个人商家不支持恢复指定其他 Owner");
  }

  const newOwnerAccountId = await resolveAccountIdByPublicId(
    deps.db,
    input.newOwnerAccountPublicId
  );
  if (!newOwnerAccountId) {
    throw new MerchantError("ACCOUNT_NOT_FOUND", 404, "指定继任 Owner 账号不存在或已注销");
  }

  const revokeLostAccountId = input.revokeLostOwnerAccountPublicId
    ? await resolveAccountIdByPublicId(deps.db, input.revokeLostOwnerAccountPublicId)
    : null;

  const clock = deps.clock ?? systemClock;
  const now = clock.now();

  await deps.db.transaction(async (tx) => {
    if (revokeLostAccountId && revokeLostAccountId !== newOwnerAccountId) {
      await tx
        .update(merchantMemberships)
        .set({ status: "revoked", revokedAt: now, updatedAt: now })
        .where(
          and(
            eq(merchantMemberships.merchantId, merchant.id),
            eq(merchantMemberships.accountId, revokeLostAccountId),
            eq(merchantMemberships.status, "active")
          )
        );
    }

    await tx
      .insert(merchantMemberships)
      .values({
        merchantId: merchant.id,
        accountId: newOwnerAccountId,
        role: "owner",
        status: "active",
        invitedByAccountId: input.adminAccountId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [merchantMemberships.merchantId, merchantMemberships.accountId],
        set: {
          role: "owner",
          status: "active",
          revokedAt: null,
          updatedAt: now,
        },
      });

    await withPublicIdCollisionRetry(async (histPublicId) => {
      await tx.insert(merchantStatusHistory).values({
        publicId: histPublicId,
        merchantId: merchant.id,
        fromStatus: merchant.operatingStatus,
        toStatus: merchant.operatingStatus,
        actorAccountId: input.adminAccountId,
        reason: `[Admin Owner Recovery] 指定账号#${newOwnerAccountId} 为新 Owner；原因：${input.reason.trim()}`,
        createdAt: now,
      });
    });
  });

  return {
    merchantPublicId: merchant.publicId,
    newOwnerAccountId,
    revokedOwnerAccountId: revokeLostAccountId,
  };
}

/**
 * 供后续 V2-T12 防跨壳关联自交易矩阵查询某账号关联的所有活跃商家（排除无业务权的 Editor 吗？
 * Q3 要求全部成员角色（含 Editor）均不得绕过 Member<->Merchant 归属自交易）。
 */
export async function listAllActiveMerchantIdsForAccount(
  db: Database,
  accountId: number
): Promise<number[]> {
  const rows = await db
    .select({ merchantId: merchantMemberships.merchantId })
    .from(merchantMemberships)
    .where(
      and(
        eq(merchantMemberships.accountId, accountId),
        eq(merchantMemberships.status, "active")
      )
    );
  return rows.map((r) => r.merchantId);
}

export interface PublicMerchantBadgeSummary {
  publicId: string;
  slug: string;
  displayName: string;
  merchantType: MerchantType;
  operatingStatus: MerchantOperatingStatus;
  badgeScope: string;
}

export interface PublicMerchantProfileView extends PublicMerchantBadgeSummary {
  bio: string;
  verificationCountryCode: string | null;
  registrationCountryCode: string | null;
  operatingCountryCode: string | null;
  publicWebsiteUrl: string | null;
  publicSupportUrl: string | null;
  publicContactInfo: string;
  showPublicContactInfo: boolean;
  verificationFactBadgeLabel: string;
  disclaimerText: string;
  verifiedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

function getVerificationFactBadgeLabel(
  row: typeof merchants.$inferSelect
): string {
  if (row.operatingStatus === "verified") {
    return row.merchantType === "individual"
      ? "已认证个人商家"
      : "已认证企业商家";
  }
  if (row.operatingStatus === "expired") return "认证已过期";
  if (row.operatingStatus === "withdrawn") return "已主动退出";
  if (row.operatingStatus === "suspended") return "已被平台暂停";
  return "待完成核验";
}

const PUBLIC_MERCHANT_DISCLAIMER =
  "主体核验徽章仅证明平台曾审核对应申报材料，绝不代表 HelloPit 对商品、服务、付款或实际履约提供担保，亦不提升成员社区信任等级。";

/**
 * 公开商家主页视图（V2-T11）：严禁返回 legalName、个人身份摘要、内部审核笔记或未勾选公开的联系方式。
 */
export async function getPublicMerchantProfile(
  db: Database,
  slugOrPublicId: string
): Promise<PublicMerchantProfileView> {
  const row = await getMerchantByPublicIdOrSlug(db, slugOrPublicId);
  return {
    publicId: row.publicId,
    slug: row.slug,
    displayName: row.displayName,
    merchantType: row.merchantType as MerchantType,
    operatingStatus: row.operatingStatus as MerchantOperatingStatus,
    badgeScope: row.badgeScope,
    bio: row.bio,
    verificationCountryCode: row.verificationCountryCode,
    registrationCountryCode: row.registrationCountryCode,
    operatingCountryCode: row.operatingCountryCode,
    publicWebsiteUrl: row.publicWebsiteUrl,
    publicSupportUrl: row.publicSupportUrl,
    publicContactInfo: row.showPublicContactInfo ? row.publicContactInfo : "",
    showPublicContactInfo: row.showPublicContactInfo,
    verificationFactBadgeLabel: getVerificationFactBadgeLabel(row),
    disclaimerText: PUBLIC_MERCHANT_DISCLAIMER,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listPublicMerchantsByIds(
  db: Database,
  merchantIds: number[]
): Promise<Map<number, PublicMerchantBadgeSummary>> {
  const uniqueIds = Array.from(new Set(merchantIds.filter((id) => Number.isInteger(id) && id > 0)));
  const map = new Map<number, PublicMerchantBadgeSummary>();
  if (uniqueIds.length === 0) return map;

  const rows = await db
    .select()
    .from(merchants)
    .where(inArray(merchants.id, uniqueIds));

  for (const r of rows) {
    map.set(r.id, {
      publicId: r.publicId,
      slug: r.slug,
      displayName: r.displayName,
      merchantType: r.merchantType as MerchantType,
      operatingStatus: r.operatingStatus as MerchantOperatingStatus,
      badgeScope: r.badgeScope,
    });
  }
  return map;
}

export async function searchPublicVerifiedMerchants(
  db: Database,
  query: string,
  limit = 10
): Promise<PublicMerchantProfileView[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];
  const pattern = `%${cleaned}%`;
  const rows = await db
    .select()
    .from(merchants)
    .where(
      and(
        eq(merchants.operatingStatus, "verified"),
        or(
          ilike(merchants.displayName, pattern),
          ilike(merchants.slug, pattern),
          ilike(merchants.bio, pattern)
        )
      )
    )
    .orderBy(desc(merchants.verifiedAt), desc(merchants.id))
    .limit(Math.min(20, Math.max(1, limit)));

  return rows.map((row) => ({
    publicId: row.publicId,
    slug: row.slug,
    displayName: row.displayName,
    merchantType: row.merchantType as MerchantType,
    operatingStatus: row.operatingStatus as MerchantOperatingStatus,
    badgeScope: row.badgeScope,
    bio: row.bio,
    verificationCountryCode: row.verificationCountryCode,
    registrationCountryCode: row.registrationCountryCode,
    operatingCountryCode: row.operatingCountryCode,
    publicWebsiteUrl: row.publicWebsiteUrl,
    publicSupportUrl: row.publicSupportUrl,
    publicContactInfo: row.showPublicContactInfo ? row.publicContactInfo : "",
    showPublicContactInfo: row.showPublicContactInfo,
    verificationFactBadgeLabel: getVerificationFactBadgeLabel(row),
    disclaimerText: PUBLIC_MERCHANT_DISCLAIMER,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function getMerchantOperatingStatusById(
  db: Database,
  merchantId: number
): Promise<MerchantOperatingStatus | null> {
  const rows = await db
    .select({ operatingStatus: merchants.operatingStatus })
    .from(merchants)
    .where(eq(merchants.id, merchantId))
    .limit(1);
  return (rows[0]?.operatingStatus as MerchantOperatingStatus | undefined) ?? null;
}

export async function listEligibleMerchantsForTradeTopic(
  db: Database,
  accountId: number
): Promise<Array<PublicMerchantBadgeSummary & { role: "owner" | "trade_manager" }>> {
  const rows = await db
    .select({
      merchant: merchants,
      role: merchantMemberships.role,
    })
    .from(merchantMemberships)
    .innerJoin(merchants, eq(merchants.id, merchantMemberships.merchantId))
    .where(
      and(
        eq(merchantMemberships.accountId, accountId),
        eq(merchantMemberships.status, "active"),
        inArray(merchantMemberships.role, ["owner", "trade_manager"]),
        eq(merchants.operatingStatus, "verified")
      )
    )
    .orderBy(desc(merchants.verifiedAt));

  return rows.map((r) => ({
    publicId: r.merchant.publicId,
    slug: r.merchant.slug,
    displayName: r.merchant.displayName,
    merchantType: r.merchant.merchantType as MerchantType,
    operatingStatus: r.merchant.operatingStatus as MerchantOperatingStatus,
    badgeScope: r.merchant.badgeScope,
    role: r.role as "owner" | "trade_manager",
  }));
}

export interface MerchantSelfTradeCheckContext {
  merchantId: number;
  publicId: string;
  displayName: string;
  merchantType: MerchantType;
  operatingStatus: MerchantOperatingStatus;
  activeMemberAccountIds: number[];
  individualFingerprintHash: string | null;
}

/**
 * 供 `marketplace` 执行 4 层防自买自卖矩阵校验（包含全部 active 成员，含 Editor，防跨壳互买）。
 */
export async function getMerchantSelfTradeCheckContext(
  db: Database,
  merchantId: number
): Promise<MerchantSelfTradeCheckContext | null> {
  const mRows = await db
    .select()
    .from(merchants)
    .where(eq(merchants.id, merchantId))
    .limit(1);
  const m = mRows[0];
  if (!m) return null;

  const [memRows, idRows] = await Promise.all([
    db
      .select({ accountId: merchantMemberships.accountId })
      .from(merchantMemberships)
      .where(
        and(
          eq(merchantMemberships.merchantId, m.id),
          eq(merchantMemberships.status, "active")
        )
      ),
    m.merchantType === "individual"
      ? db
          .select({ fingerprint: individualMerchantIdentities.naturalPersonFingerprintHash })
          .from(individualMerchantIdentities)
          .where(eq(individualMerchantIdentities.merchantId, m.id))
          .limit(1)
      : Promise.resolve([]),
  ]);

  return {
    merchantId: m.id,
    publicId: m.publicId,
    displayName: m.displayName,
    merchantType: m.merchantType as MerchantType,
    operatingStatus: m.operatingStatus as MerchantOperatingStatus,
    activeMemberAccountIds: memRows.map((r) => r.accountId),
    individualFingerprintHash: idRows[0]?.fingerprint ?? null,
  };
}

export async function getAccountNaturalPersonFingerprintHash(
  db: Database,
  accountId: number
): Promise<string | null> {
  const rows = await db
    .select({ fingerprint: individualMerchantIdentities.naturalPersonFingerprintHash })
    .from(individualMerchantIdentities)
    .where(eq(individualMerchantIdentities.ownerAccountId, accountId))
    .limit(1);
  return rows[0]?.fingerprint ?? null;
}

/**
 * 仅返回当前有效的 Owner 与 Trade Manager 账号 ID，供交易意向/状态通知投递（严格排除 Editor）。
 */
export async function listMerchantTradeNotificationAccountIds(
  db: Database,
  merchantId: number
): Promise<number[]> {
  const rows = await db
    .select({ accountId: merchantMemberships.accountId })
    .from(merchantMemberships)
    .where(
      and(
        eq(merchantMemberships.merchantId, merchantId),
        eq(merchantMemberships.status, "active"),
        inArray(merchantMemberships.role, ["owner", "trade_manager"])
      )
    );
  return rows.map((r) => r.accountId);
}

/**
 * 返回某账号名下具有交易管理权（owner / trade_manager，严格排除 Editor）的所有商家 ID，
 * 不限制商家当前是否为 verified，以便接管/查阅历史与在途交易记录。
 */
export async function listTradeAuthorizedMerchantIdsForAccount(
  db: Database,
  accountId: number
): Promise<number[]> {
  const rows = await db
    .select({ merchantId: merchantMemberships.merchantId })
    .from(merchantMemberships)
    .where(
      and(
        eq(merchantMemberships.accountId, accountId),
        eq(merchantMemberships.status, "active"),
        inArray(merchantMemberships.role, ["owner", "trade_manager"])
      )
    );
  return rows.map((r) => r.merchantId);
}

/**
 * 公开个人主页展示用：仅返回账号活跃参与且已通过公开认证的商家摘要，严禁泄露草稿/私有商家与内部字段。
 */
export async function listPublicVerifiedMerchantsByAccountId(
  db: Database,
  accountId: number
): Promise<Array<PublicMerchantBadgeSummary & { bio: string; verifiedAt: string | null }>> {
  if (!Number.isInteger(accountId) || accountId <= 0) {
    return [];
  }

  const rows = await db
    .select({
      id: merchants.id,
      publicId: merchants.publicId,
      slug: merchants.slug,
      displayName: merchants.displayName,
      merchantType: merchants.merchantType,
      operatingStatus: merchants.operatingStatus,
      badgeScope: merchants.badgeScope,
      bio: merchants.bio,
      verifiedAt: merchants.verifiedAt,
    })
    .from(merchantMemberships)
    .innerJoin(merchants, eq(merchantMemberships.merchantId, merchants.id))
    .where(
      and(
        eq(merchantMemberships.accountId, accountId),
        eq(merchantMemberships.status, "active"),
        eq(merchants.operatingStatus, "verified")
      )
    )
    .orderBy(desc(merchants.verifiedAt), desc(merchants.id));

  return rows.map((row) => ({
    publicId: row.publicId,
    slug: row.slug,
    displayName: row.displayName,
    merchantType: row.merchantType as MerchantType,
    operatingStatus: row.operatingStatus as MerchantOperatingStatus,
    badgeScope: row.badgeScope,
    bio: row.bio,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
  }));
}
