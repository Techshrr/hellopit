import {
  CONTACT_VISIBILITIES,
  TRADE_CURRENCIES,
  TRADE_KINDS,
  TRADE_STATUSES,
  type ContactVisibility,
  type TradeCurrency,
  type TradeKind,
  type TradeStatus,
} from "@/shared/config/v1-defaults";
import { DiscussionError } from "./errors";

export {
  CONTACT_VISIBILITIES,
  TRADE_KINDS,
  TRADE_STATUSES,
  type ContactVisibility,
  type TradeKind,
  type TradeStatus,
};

export type TradeTransitionRole = "author" | "moderator" | "admin" | "system";

export interface CreateTradeInput {
  tradeKind: TradeKind;
  priceAmount?: string | null;
  currency?: string | null;
  isNegotiable?: boolean;
  contactInfo?: string | null;
  contactVisibility?: ContactVisibility;
}

export interface VisibleTradeContactResult {
  hasContact: boolean;
  contactVisible: boolean;
  contactInfo: string | null;
  requiredVisibility: ContactVisibility;
}

export function normalizeTradeInput(
  input: CreateTradeInput,
  supportedCurrencies: readonly TradeCurrency[] = TRADE_CURRENCIES
): {
  tradeKind: TradeKind;
  priceAmount: string | null;
  currency: TradeCurrency | null;
  isNegotiable: boolean;
  contactInfo: string | null;
  contactVisibility: ContactVisibility;
} {
  const isNegotiable = Boolean(input.isNegotiable);
  const rawPrice = input.priceAmount?.trim() || null;
  const rawCurrency = input.currency?.trim().toUpperCase() || null;
  const contactInfo = input.contactInfo?.trim() || null;
  const contactVisibility: ContactVisibility =
    input.contactVisibility === "tl1" ? "tl1" : "member";

  if (rawPrice !== null) {
    if (!/^\d+(\.\d{1,2})?$/.test(rawPrice) || Number(rawPrice) < 0) {
      throw new DiscussionError(
        "INVALID_TRADE_PRICE",
        400,
        "交易价格必须为非负数字（最多两位小数）"
      );
    }
    if (!rawCurrency || !supportedCurrencies.includes(rawCurrency as TradeCurrency)) {
      throw new DiscussionError(
        "UNSUPPORTED_TRADE_CURRENCY",
        400,
        `不支持的币种，仅支持：${supportedCurrencies.join(", ")}`
      );
    }
  } else if (rawCurrency && !supportedCurrencies.includes(rawCurrency as TradeCurrency)) {
    throw new DiscussionError(
      "UNSUPPORTED_TRADE_CURRENCY",
      400,
      `不支持的币种，仅支持：${supportedCurrencies.join(", ")}`
    );
  }

  if (input.tradeKind === "sell" && rawPrice === null && !isNegotiable) {
    throw new DiscussionError(
      "TRADE_PRICE_REQUIRED",
      400,
      "出售类 Trade Topic 必须明确标注价格或勾选“面议”"
    );
  }

  if (contactInfo && contactInfo.length > 300) {
    throw new DiscussionError("INVALID_CONTACT_INFO", 400, "外部联系方式不得超过 300 字符");
  }

  return {
    tradeKind: input.tradeKind,
    priceAmount: rawPrice,
    currency: (rawCurrency as TradeCurrency | null) ?? null,
    isNegotiable,
    contactInfo,
    contactVisibility,
  };
}

/**
 * 纯领域 Trade Topic 五态状态机转移守卫：
 * - Active -> Completed/Closed（作者/治理）、Expired（系统/治理）、Disputed（仅治理）；
 * - Completed / Closed / Expired -> Active（作者/治理重激活）；
 * - Disputed -> 仅 Moderator/Admin 可解除，作者操作一律抛出 403 TRADE_DISPUTED_LOCKED。
 */
export function assertValidTradeTransition(
  fromStatus: TradeStatus,
  toStatus: TradeStatus,
  actorRole: TradeTransitionRole
): void {
  if (fromStatus === "Disputed") {
    if (actorRole === "author" || actorRole === "system") {
      throw new DiscussionError(
        "TRADE_DISPUTED_LOCKED",
        403,
        "争议冻结（Disputed）期间作者无法修改交易状态，仅 Moderator/Admin 可解除"
      );
    }
    if (
      toStatus === "Active" ||
      toStatus === "Completed" ||
      toStatus === "Closed" ||
      toStatus === "Expired"
    ) {
      return;
    }
    throw new DiscussionError(
      "INVALID_TRADE_TRANSITION",
      409,
      `不允许从 ${fromStatus} 转换至 ${toStatus}`
    );
  }

  if (fromStatus === toStatus) {
    throw new DiscussionError(
      "INVALID_TRADE_TRANSITION",
      409,
      `交易当前已处于 ${toStatus} 状态`
    );
  }

  if (fromStatus === "Active") {
    if (toStatus === "Completed" || toStatus === "Closed") {
      if (actorRole === "author" || actorRole === "moderator" || actorRole === "admin") {
        return;
      }
    }
    if (toStatus === "Expired") {
      if (actorRole === "system" || actorRole === "moderator" || actorRole === "admin") {
        return;
      }
    }
    if (toStatus === "Disputed") {
      if (actorRole === "moderator" || actorRole === "admin") {
        return;
      }
      throw new DiscussionError(
        "FORBIDDEN",
        403,
        "仅 Moderator 或 Admin 可触发交易争议冻结"
      );
    }
  }

  if (fromStatus === "Completed" || fromStatus === "Closed" || fromStatus === "Expired") {
    if (toStatus === "Active") {
      if (actorRole === "author" || actorRole === "moderator" || actorRole === "admin") {
        return;
      }
    }
    if (toStatus === "Disputed" && (actorRole === "moderator" || actorRole === "admin")) {
      return;
    }
  }

  throw new DiscussionError(
    "INVALID_TRADE_TRANSITION",
    409,
    `角色 ${actorRole} 不允许执行从 ${fromStatus} 到 ${toStatus} 的状态转换`
  );
}

/**
 * 联系方式全链路服务端权限裁决：
 * 默认仅已激活登录 Member 可见，作者可收紧为 TL1+ 可见；
 * 无权用户只获得 hasContact=true 与 contactInfo=null，防止出现在任何 SSR/RSC/JSON 载荷中。
 */
export function resolveVisibleTradeContact(
  contactInfo: string | null | undefined,
  visibility: ContactVisibility,
  viewer: { trustLevel: number } | null
): VisibleTradeContactResult {
  const cleaned = contactInfo?.trim() || null;
  if (!cleaned) {
    return {
      hasContact: false,
      contactVisible: false,
      contactInfo: null,
      requiredVisibility: visibility,
    };
  }

  if (!viewer) {
    return {
      hasContact: true,
      contactVisible: false,
      contactInfo: null,
      requiredVisibility: visibility,
    };
  }

  if (visibility === "tl1" && viewer.trustLevel < 1) {
    return {
      hasContact: true,
      contactVisible: false,
      contactInfo: null,
      requiredVisibility: visibility,
    };
  }

  return {
    hasContact: true,
    contactVisible: true,
    contactInfo: cleaned,
    requiredVisibility: visibility,
  };
}
