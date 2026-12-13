import { describe, expect, it } from "vitest";
import {
  assertValidTradeTransition,
  normalizeTradeInput,
  resolveVisibleTradeContact,
} from "@/modules/discussion";

describe("T16 Trade Topic 纯领域五态状态机与隐私裁决单元测试", () => {
  it("应严格校验五态合法转移矩阵并禁止作者修改 Disputed", () => {
    // Active -> Completed / Closed (作者与治理均可)
    expect(() => assertValidTradeTransition("Active", "Completed", "author")).not.toThrow();
    expect(() => assertValidTradeTransition("Active", "Closed", "author")).not.toThrow();
    expect(() => assertValidTradeTransition("Active", "Expired", "system")).not.toThrow();
    expect(() => assertValidTradeTransition("Active", "Disputed", "moderator")).not.toThrow();

    // 作者不得直接触发 Disputed 或 Expired
    expect(() => assertValidTradeTransition("Active", "Disputed", "author")).toThrow(
      /Moderator/
    );
    expect(() => assertValidTradeTransition("Active", "Expired", "author")).toThrow();

    // Completed / Closed / Expired -> Active 重激活
    expect(() => assertValidTradeTransition("Completed", "Active", "author")).not.toThrow();
    expect(() => assertValidTradeTransition("Closed", "Active", "author")).not.toThrow();
    expect(() => assertValidTradeTransition("Expired", "Active", "author")).not.toThrow();

    // Disputed 冻结期间：作者与系统全部被拒，仅 Moderator / Admin 可解除
    expect(() => assertValidTradeTransition("Disputed", "Active", "author")).toThrow(
      /Disputed/
    );
    expect(() => assertValidTradeTransition("Disputed", "Closed", "author")).toThrow();
    expect(() => assertValidTradeTransition("Disputed", "Expired", "system")).toThrow();
    expect(() => assertValidTradeTransition("Disputed", "Active", "moderator")).not.toThrow();
    expect(() => assertValidTradeTransition("Disputed", "Closed", "admin")).not.toThrow();
  });

  it("应校验出售明盘/面议与支持币种", () => {
    expect(() =>
      normalizeTradeInput({ tradeKind: "sell", isNegotiable: false })
    ).toThrow(/价格/);

    expect(() =>
      normalizeTradeInput({
        tradeKind: "sell",
        priceAmount: "100.00",
        currency: "BTC",
      })
    ).toThrow(/币种/);

    expect(
      normalizeTradeInput({
        tradeKind: "sell",
        priceAmount: "299.50",
        currency: "cny",
        contactInfo: "tg: @seller",
      })
    ).toMatchObject({
      tradeKind: "sell",
      priceAmount: "299.50",
      currency: "CNY",
      isNegotiable: false,
      contactVisibility: "member",
    });

    expect(
      normalizeTradeInput({ tradeKind: "sell", isNegotiable: true })
    ).toMatchObject({
      isNegotiable: true,
      priceAmount: null,
      currency: null,
    });
  });

  it("联系方式权限裁决应彻底屏蔽无权访问者的原文", () => {
    expect(resolveVisibleTradeContact("tg: @hi", "member", null)).toEqual({
      hasContact: true,
      contactVisible: false,
      contactInfo: null,
      requiredVisibility: "member",
    });

    expect(resolveVisibleTradeContact("tg: @hi", "tl1", { trustLevel: 0 })).toEqual({
      hasContact: true,
      contactVisible: false,
      contactInfo: null,
      requiredVisibility: "tl1",
    });

    expect(resolveVisibleTradeContact("tg: @hi", "tl1", { trustLevel: 1 })).toEqual({
      hasContact: true,
      contactVisible: true,
      contactInfo: "tg: @hi",
      requiredVisibility: "tl1",
    });
  });
});
