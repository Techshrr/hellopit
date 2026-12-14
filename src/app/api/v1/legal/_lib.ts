import { NextResponse } from "next/server";
import {
  assertRequiredLegalAcceptances,
  LegalError,
  type LegalScope,
} from "@/modules/legal";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export function handleLegalRouteError(error: unknown): NextResponse {
  if (error instanceof LegalError) {
    return jsonNoStore(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      },
      { status: error.status }
    );
  }
  return jsonNoStore(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "法律政策服务处理失败，请稍后重试",
      },
    },
    { status: 500 }
  );
}

/**
 * 在受控写操作（发帖/回复/Append、商家入驻、交易动作）前执行重大修订重签检查；
 * 缺签最新生效 Major Revision 时统一返回 `409 LEGAL_ACCEPTANCE_REQUIRED` 及待签清单。
 */
export async function enforceLegalAcceptanceGate(
  accountId: number,
  scope: LegalScope,
  options?: { merchantId?: number | null }
): Promise<NextResponse | null> {
  try {
    await assertRequiredLegalAcceptances(getDb(), accountId, scope, options);
    return null;
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
