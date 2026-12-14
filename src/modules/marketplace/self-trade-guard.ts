import { getPublicAuthorsByIds } from "@/modules/identity";
import {
  assertMerchantTradeAccess,
  getAccountNaturalPersonFingerprintHash,
  getMerchantByPublicIdOrSlug,
  getMerchantSelfTradeCheckContext,
  listMerchantTradeNotificationAccountIds,
  listPublicMerchantsByIds,
  MerchantError,
  type MerchantSelfTradeCheckContext,
} from "@/modules/merchant";
import type { Database } from "@/shared/db";
import { MarketplaceError } from "./errors";

export type TradePartyType = "member" | "merchant";

export interface TradePartyRef {
  partyType: TradePartyType;
  partyId: number;
}

export interface TradePartyDisplay {
  partyType: TradePartyType;
  partyId: number;
  publicId: string;
  displayName: string;
  slug: string | null;
}

export function isSameTradeParty(a: TradePartyRef, b: TradePartyRef): boolean {
  return a.partyType === b.partyType && a.partyId === b.partyId;
}

/**
 * 4 层防自买自卖矩阵（V2-T12 / Q3）：
 * 1. 同主体（Member vs 同 Member，Merchant vs 同 Merchant）直接拒绝；
 * 2. 同操作人（Actor Member === 对手个人 / 发起人与接受人为同一账号）直接拒绝；
 * 3. Member <-> Merchant（含 Editor 在内的全量活跃成员归属）或双 Merchant 存在交叉活跃成员直接拒绝；
 * 4. 同一自然人跨多个人账号 / 个人商家指纹跨壳自交易直接拒绝。
 */
export async function assertNoSelfTrade(
  db: Database,
  input: {
    partyA: TradePartyRef;
    partyB: TradePartyRef;
    actorAccountIdsA?: number[];
    actorAccountIdsB?: number[];
  }
): Promise<void> {
  if (isSameTradeParty(input.partyA, input.partyB)) {
    throw new MarketplaceError(
      "SELF_TRADE_FORBIDDEN",
      403,
      "禁止同一交易主体自买自卖"
    );
  }

  const actorsA = new Set((input.actorAccountIdsA ?? []).filter((id) => id > 0));
  const actorsB = new Set((input.actorAccountIdsB ?? []).filter((id) => id > 0));
  if (input.partyA.partyType === "member") {
    actorsA.add(input.partyA.partyId);
  }
  if (input.partyB.partyType === "member") {
    actorsB.add(input.partyB.partyId);
  }

  for (const accId of actorsA) {
    if (actorsB.has(accId)) {
      throw new MarketplaceError(
        "SELF_TRADE_FORBIDDEN",
        403,
        "同一成员账号不得同时代表买方与卖方参与交易"
      );
    }
  }

  const [ctxA, ctxB] = await Promise.all([
    input.partyA.partyType === "merchant"
      ? getMerchantSelfTradeCheckContext(db, input.partyA.partyId)
      : Promise.resolve(null),
    input.partyB.partyType === "merchant"
      ? getMerchantSelfTradeCheckContext(db, input.partyB.partyId)
      : Promise.resolve(null),
  ]);

  if (ctxA) {
    for (const memAccId of ctxA.activeMemberAccountIds) {
      actorsA.add(memAccId);
    }
  }
  if (ctxB) {
    for (const memAccId of ctxB.activeMemberAccountIds) {
      actorsB.add(memAccId);
    }
  }

  for (const accId of actorsA) {
    if (actorsB.has(accId)) {
      throw new MarketplaceError(
        "SELF_TRADE_FORBIDDEN",
        403,
        "商家关联成员与本商家或同组成员之间禁止自买自卖"
      );
    }
  }

  const [fpSetA, fpSetB] = await Promise.all([
    collectNaturalPersonFingerprints(db, ctxA, actorsA),
    collectNaturalPersonFingerprints(db, ctxB, actorsB),
  ]);

  for (const fp of fpSetA) {
    if (fpSetB.has(fp)) {
      throw new MarketplaceError(
        "SELF_TRADE_FORBIDDEN",
        403,
        "检测到同一自然人身份关联双方交易主体，禁止跨账号自买自卖"
      );
    }
  }
}

async function collectNaturalPersonFingerprints(
  db: Database,
  merchantCtx: MerchantSelfTradeCheckContext | null,
  relatedAccountIds: Set<number>
): Promise<Set<string>> {
  const result = new Set<string>();
  if (merchantCtx?.individualFingerprintHash) {
    result.add(merchantCtx.individualFingerprintHash);
  }
  const lookups = Array.from(relatedAccountIds).map((id) =>
    getAccountNaturalPersonFingerprintHash(db, id)
  );
  const hashes = await Promise.all(lookups);
  for (const h of hashes) {
    if (h) {
      result.add(h);
    }
  }
  return result;
}

/**
 * 校验当前 Member 是否有权代表给定 `TradeParty` 执行交易动作（含接受/拒绝/撤回等）：
 * - `member`: 必须本人账号一致；
 * - `merchant`: 商家必须处于 `verified` 经营态，且该账号是有效 `owner` 或 `trade_manager`（`Editor` 直接 403）。
 */
export async function assertActorAuthorizedForParty(
  db: Database,
  party: TradePartyRef,
  actorAccountId: number,
  options: { requireVerifiedMerchant?: boolean } = { requireVerifiedMerchant: true }
): Promise<void> {
  if (party.partyType === "member") {
    if (party.partyId !== actorAccountId) {
      throw new MarketplaceError(
        "FORBIDDEN",
        403,
        "仅交易参与本人可执行该操作"
      );
    }
    return;
  }

  const ctx = await getMerchantSelfTradeCheckContext(db, party.partyId);
  if (!ctx) {
    throw new MarketplaceError("MERCHANT_NOT_FOUND", 404, "对应商家主体不存在");
  }
  if (options.requireVerifiedMerchant !== false && ctx.operatingStatus !== "verified") {
    throw new MarketplaceError(
      "MERCHANT_NOT_VERIFIED",
      409,
      "商家当前非有效核验（Verified）经营状态，无法处理交易意向"
    );
  }

  try {
    await assertMerchantTradeAccess(db, party.partyId, actorAccountId);
  } catch (err) {
    if (err instanceof MerchantError) {
      throw new MarketplaceError(err.code, err.status, err.message);
    }
    throw err;
  }
}

/**
 * 解析由商家 publicId/slug 发起意向时的主体与权限检验。
 */
export async function resolveRequesterParty(
  db: Database,
  actorAccountId: number,
  merchantPublicId?: string | null
): Promise<{
  party: TradePartyRef;
  displayName: string;
}> {
  if (!merchantPublicId || !merchantPublicId.trim()) {
    const map = await getPublicAuthorsByIds(db, [actorAccountId]);
    const author = map.get(actorAccountId);
    return {
      party: { partyType: "member", partyId: actorAccountId },
      displayName: author?.displayName || author?.username || `Member #${actorAccountId}`,
    };
  }

  let m;
  try {
    m = await getMerchantByPublicIdOrSlug(db, merchantPublicId.trim());
  } catch (err) {
    if (err instanceof MerchantError) {
      throw new MarketplaceError(err.code, err.status, err.message);
    }
    throw err;
  }

  if (m.operatingStatus !== "verified") {
    throw new MarketplaceError(
      "MERCHANT_NOT_VERIFIED",
      409,
      "仅有效核验（Verified）状态的商家才可代表商家发起交易意向"
    );
  }

  try {
    await assertMerchantTradeAccess(db, m.id, actorAccountId);
  } catch (err) {
    if (err instanceof MerchantError) {
      throw new MarketplaceError(err.code, err.status, err.message);
    }
    throw err;
  }

  return {
    party: { partyType: "merchant", partyId: m.id },
    displayName: m.displayName,
  };
}

/**
 * 查找指定交易主体应接收业务邮件通知的有效账号列表：
 * - 个人主体返回其本人 accountId（加上可选回退操作人）；
 * - 企业商家主体返回全部有效 `owner` + `trade_manager`（严格排除 `editor`）。
 */
export async function resolvePartyNotificationAccountIds(
  db: Database,
  party: TradePartyRef,
  fallbackActorId?: number | null
): Promise<number[]> {
  if (party.partyType === "member") {
    return [party.partyId];
  }
  const ids = await listMerchantTradeNotificationAccountIds(db, party.partyId);
  if (ids.length === 0 && fallbackActorId && fallbackActorId > 0) {
    return [fallbackActorId];
  }
  return Array.from(new Set(ids));
}

export async function resolveTradePartyDisplayMap(
  db: Database,
  parties: TradePartyRef[]
): Promise<Map<string, TradePartyDisplay>> {
  const memberIds = Array.from(
    new Set(parties.filter((p) => p.partyType === "member").map((p) => p.partyId))
  );
  const merchantIds = Array.from(
    new Set(parties.filter((p) => p.partyType === "merchant").map((p) => p.partyId))
  );

  const [authorsMap, merchantsMap] = await Promise.all([
    memberIds.length > 0 ? getPublicAuthorsByIds(db, memberIds) : Promise.resolve(new Map()),
    merchantIds.length > 0 ? listPublicMerchantsByIds(db, merchantIds) : Promise.resolve(new Map()),
  ]);

  const out = new Map<string, TradePartyDisplay>();
  for (const p of parties) {
    const key = `${p.partyType}:${p.partyId}`;
    if (out.has(key)) continue;
    if (p.partyType === "member") {
      const a = authorsMap.get(p.partyId);
      out.set(key, {
        partyType: "member",
        partyId: p.partyId,
        publicId: a?.publicId ?? "",
        displayName: a?.deleted ? "[已注销成员]" : a?.displayName || a?.username || `#${p.partyId}`,
        slug: a?.username ?? null,
      });
    } else {
      const m = merchantsMap.get(p.partyId);
      out.set(key, {
        partyType: "merchant",
        partyId: p.partyId,
        publicId: m?.publicId ?? "",
        displayName: m?.displayName ?? `Merchant #${p.partyId}`,
        slug: m?.slug ?? null,
      });
    }
  }
  return out;
}

export function partyKey(p: TradePartyRef): string {
  return `${p.partyType}:${p.partyId}`;
}
