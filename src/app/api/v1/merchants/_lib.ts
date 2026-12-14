import { NextResponse } from "next/server";
import { ensureEmailDispatchRegistered } from "@/app/_lib/email-dispatch-bootstrap";
import { IdentityError } from "@/modules/identity";
import { LegalError } from "@/modules/legal";
import { MerchantError } from "@/modules/merchant";
import { createLogger } from "@/shared/logger";
import { jsonNoStore } from "@/shared/security";

const logger = createLogger("api-merchants");

ensureEmailDispatchRegistered();

export function handleMerchantRouteError(error: unknown): NextResponse {
  if (
    error instanceof MerchantError ||
    error instanceof LegalError ||
    error instanceof IdentityError
  ) {
    return jsonNoStore(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error instanceof MerchantError || error instanceof LegalError
            ? error.details
              ? { details: error.details }
              : {}
            : {}),
        },
      },
      { status: error.status }
    );
  }

  logger.error("Unexpected error in merchant route", {
    error: error instanceof Error ? error.message : String(error),
  });
  return jsonNoStore(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "服务器处理商家请求失败，请稍后再试",
      },
    },
    { status: 500 }
  );
}
