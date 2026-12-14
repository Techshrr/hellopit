import { asc, eq } from "drizzle-orm";
import { systemClock, type Clock } from "@/shared/clock";
import type { Database } from "@/shared/db";
import { LegalError } from "./errors";
import { jurisdictionPolicies } from "./schema";

export type JurisdictionCapability =
  | "individual_merchant"
  | "business_merchant"
  | "trade";

/**
 * Q14 明确隔离的四类地区语义（严禁混用）：
 * 1. account_residence：Member 声明居住国家/地区（accounts.residence_country_code）
 * 2. merchant_registration：企业或个人商家注册/经营国家/地区
 * 3. identity_document：身份核验签发国家/地区
 * 4. auxiliary_ip：请求 IP 推测国家/地区（仅作辅助风控信号，绝不能单独替代法定声明或决定准入身份）
 */
export type JurisdictionRegionDimension =
  | "account_residence"
  | "merchant_registration"
  | "identity_document"
  | "auxiliary_ip";

export interface PublicJurisdictionCheckView {
  countryCode: string;
  configured: boolean;
  individualMerchantEnabled: boolean;
  businessMerchantEnabled: boolean;
  tradeEnabled: boolean;
  minimumAge: number | null;
  privacyRequestSlaDays: number | null;
  updatedAt: string | null;
}

export interface AdminJurisdictionPolicyView extends PublicJurisdictionCheckView {
  notes: string;
}

export interface JurisdictionAssertionInput {
  capability: JurisdictionCapability;
  /** 用户/申请人声明的居住国家代码（ISO 3166-1 alpha-2） */
  accountResidenceCountryCode?: string | null;
  /** 商家主体注册或经营国家代码（ISO 3166-1 alpha-2） */
  merchantRegistrationCountryCode?: string | null;
  /** 身份核验证件所属国家代码（ISO 3166-1 alpha-2） */
  identityDocumentCountryCode?: string | null;
  /** 辅助风控 IP 所属国家代码（绝不参与准入授权，仅校验比对提示风控差异） */
  auxiliaryIpCountryCode?: string | null;
}

export interface JurisdictionAssertionResult {
  checkedCountryCodes: string[];
  policies: PublicJurisdictionCheckView[];
  ipCountryMismatch: boolean;
}

const ISO_ALPHA2_REGEX = /^[A-Z]{2}$/;

export function normalizeIsoCountryCode(raw: string | null | undefined): string {
  const normalized = (raw ?? "").trim().toUpperCase();
  if (!ISO_ALPHA2_REGEX.test(normalized)) {
    throw new LegalError(
      "INVALID_COUNTRY_CODE",
      400,
      "地区代码必须为有效的两位 ISO 3166-1 国家/地区字母代码（例如 CN、US、SG）"
    );
  }
  return normalized;
}

function normalizeOptionalIsoCountryCode(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return null;
  }
  return normalizeIsoCountryCode(raw);
}

function toPublicView(
  countryCode: string,
  row: typeof jurisdictionPolicies.$inferSelect | undefined
): PublicJurisdictionCheckView {
  if (!row) {
    return {
      countryCode,
      configured: false,
      individualMerchantEnabled: false,
      businessMerchantEnabled: false,
      tradeEnabled: false,
      minimumAge: null,
      privacyRequestSlaDays: null,
      updatedAt: null,
    };
  }
  return {
    countryCode: row.countryCode,
    configured: true,
    individualMerchantEnabled: row.individualMerchantEnabled,
    businessMerchantEnabled: row.businessMerchantEnabled,
    tradeEnabled: row.tradeEnabled,
    minimumAge: row.minimumAge ?? null,
    privacyRequestSlaDays: row.privacyRequestSlaDays ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAdminView(row: typeof jurisdictionPolicies.$inferSelect): AdminJurisdictionPolicyView {
  return {
    ...toPublicView(row.countryCode, row),
    notes: row.notes,
  };
}

/**
 * 公开查询单一国家/地区的准入开放情况（未配置地区默认全能力关闭，绝不泄露内部风控 notes）。
 */
export async function checkJurisdictionPolicy(
  db: Database,
  countryCode: string
): Promise<PublicJurisdictionCheckView> {
  const normalized = normalizeIsoCountryCode(countryCode);
  const rows = await db
    .select()
    .from(jurisdictionPolicies)
    .where(eq(jurisdictionPolicies.countryCode, normalized))
    .limit(1);

  return toPublicView(normalized, rows[0]);
}

function isCapabilityEnabled(
  policy: PublicJurisdictionCheckView,
  capability: JurisdictionCapability
): boolean {
  if (!policy.configured) {
    return false;
  }
  if (capability === "individual_merchant") {
    return policy.individualMerchantEnabled;
  }
  if (capability === "business_merchant") {
    return policy.businessMerchantEnabled;
  }
  return policy.tradeEnabled;
}

/**
 * 多维地区准入门禁（V2-T05）：
 * - 严格基于用户声明、商家注册与证件签发国家评估；
 * - 未配置地区默认拒绝并抛出 403 JURISDICTION_RESTRICTED；
 * - 严禁仅凭请求 IP 决定法律准入身份或绕过声明地校验。
 */
export async function assertJurisdictionAllowed(
  db: Database,
  input: JurisdictionAssertionInput
): Promise<JurisdictionAssertionResult> {
  const residenceCode = normalizeOptionalIsoCountryCode(input.accountResidenceCountryCode);
  const businessCode = normalizeOptionalIsoCountryCode(input.merchantRegistrationCountryCode);
  const identityCode = normalizeOptionalIsoCountryCode(input.identityDocumentCountryCode);
  const auxiliaryIpCode = normalizeOptionalIsoCountryCode(input.auxiliaryIpCountryCode);

  const requiredDimensions: Array<{
    dimension: JurisdictionRegionDimension;
    code: string;
  }> = [];

  if (input.capability === "individual_merchant") {
    const primary = residenceCode ?? identityCode;
    if (!primary) {
      throw new LegalError(
        "JURISDICTION_RESTRICTED",
        403,
        "申请个人商家前须先申报有效的居住国家/地区或身份核验国家/地区",
        {
          capability: input.capability,
          reason: "COUNTRY_NOT_DECLARED",
        }
      );
    }
    if (residenceCode) {
      requiredDimensions.push({ dimension: "account_residence", code: residenceCode });
    }
    if (identityCode && identityCode !== residenceCode) {
      requiredDimensions.push({ dimension: "identity_document", code: identityCode });
    }
  } else if (input.capability === "business_merchant") {
    const primary = businessCode ?? residenceCode;
    if (!primary) {
      throw new LegalError(
        "JURISDICTION_RESTRICTED",
        403,
        "申请企业商家前须先申报主体注册国家/地区",
        {
          capability: input.capability,
          reason: "COUNTRY_NOT_DECLARED",
        }
      );
    }
    if (businessCode) {
      requiredDimensions.push({ dimension: "merchant_registration", code: businessCode });
    }
    if (residenceCode && residenceCode !== businessCode) {
      requiredDimensions.push({ dimension: "account_residence", code: residenceCode });
    }
  } else {
    const primary = businessCode ?? residenceCode;
    if (!primary) {
      throw new LegalError(
        "JURISDICTION_RESTRICTED",
        403,
        "参与该交易操作前须先设置有效的国家/地区偏好",
        {
          capability: input.capability,
          reason: "COUNTRY_NOT_DECLARED",
        }
      );
    }
    requiredDimensions.push({
      dimension: businessCode ? "merchant_registration" : "account_residence",
      code: primary,
    });
  }

  const policies: PublicJurisdictionCheckView[] = [];
  for (const item of requiredDimensions) {
    const policy = await checkJurisdictionPolicy(db, item.code);
    if (!isCapabilityEnabled(policy, input.capability)) {
      throw new LegalError(
        "JURISDICTION_RESTRICTED",
        403,
        `国家/地区 ${item.code} 当前未开放「${input.capability}」能力，请查阅规则说明或联系平台合规支持`,
        {
          countryCode: item.code,
          regionDimension: item.dimension,
          capability: input.capability,
          configured: policy.configured,
        }
      );
    }
    policies.push(policy);
  }

  const primaryDeclared = requiredDimensions[0]?.code ?? null;
  const ipCountryMismatch = Boolean(
    auxiliaryIpCode && primaryDeclared && auxiliaryIpCode !== primaryDeclared
  );

  return {
    checkedCountryCodes: requiredDimensions.map((d) => d.code),
    policies,
    ipCountryMismatch,
  };
}

export async function listJurisdictionPolicies(
  db: Database
): Promise<AdminJurisdictionPolicyView[]> {
  const rows = await db
    .select()
    .from(jurisdictionPolicies)
    .orderBy(asc(jurisdictionPolicies.countryCode));
  return rows.map(toAdminView);
}

export interface UpsertJurisdictionPolicyInput {
  countryCode: string;
  individualMerchantEnabled: boolean;
  businessMerchantEnabled: boolean;
  tradeEnabled: boolean;
  minimumAge?: number | null;
  privacyRequestSlaDays?: number | null;
  notes?: string;
}

export async function upsertJurisdictionPolicy(
  deps: { db: Database; clock?: Clock },
  input: UpsertJurisdictionPolicyInput
): Promise<{
  previous: AdminJurisdictionPolicyView | null;
  current: AdminJurisdictionPolicyView;
}> {
  const countryCode = normalizeIsoCountryCode(input.countryCode);

  if (
    input.minimumAge !== undefined &&
    input.minimumAge !== null &&
    (!Number.isInteger(input.minimumAge) || input.minimumAge < 13 || input.minimumAge > 120)
  ) {
    throw new LegalError(
      "INVALID_JURISDICTION_POLICY",
      400,
      "最低年龄门槛须为 13 至 120 之间的整数（或留空表示待配置）"
    );
  }

  if (
    input.privacyRequestSlaDays !== undefined &&
    input.privacyRequestSlaDays !== null &&
    (!Number.isInteger(input.privacyRequestSlaDays) ||
      input.privacyRequestSlaDays < 1 ||
      input.privacyRequestSlaDays > 365)
  ) {
    throw new LegalError(
      "INVALID_JURISDICTION_POLICY",
      400,
      "隐私请求法定处理时限 SLA 须为 1 至 365 天之间的整数（或留空）"
    );
  }

  const now = (deps.clock ?? systemClock).now();
  const normalizedNotes = (input.notes ?? "").trim().slice(0, 2000);

  return deps.db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(jurisdictionPolicies)
      .where(eq(jurisdictionPolicies.countryCode, countryCode))
      .limit(1);
    const previous = existingRows[0] ? toAdminView(existingRows[0]) : null;

    const saved = await tx
      .insert(jurisdictionPolicies)
      .values({
        countryCode,
        individualMerchantEnabled: input.individualMerchantEnabled,
        businessMerchantEnabled: input.businessMerchantEnabled,
        tradeEnabled: input.tradeEnabled,
        minimumAge: input.minimumAge ?? null,
        privacyRequestSlaDays: input.privacyRequestSlaDays ?? null,
        notes: normalizedNotes,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: jurisdictionPolicies.countryCode,
        set: {
          individualMerchantEnabled: input.individualMerchantEnabled,
          businessMerchantEnabled: input.businessMerchantEnabled,
          tradeEnabled: input.tradeEnabled,
          minimumAge: input.minimumAge ?? null,
          privacyRequestSlaDays: input.privacyRequestSlaDays ?? null,
          notes: normalizedNotes,
          updatedAt: now,
        },
      })
      .returning();

    return {
      previous,
      current: toAdminView(saved[0]!),
    };
  });
}
