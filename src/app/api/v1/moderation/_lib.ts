import { NextResponse } from "next/server";
import { ModerationError } from "@/modules/moderation";
import { jsonNoStore, NO_STORE_HEADERS } from "@/shared/security";

export function handleModerationRouteError(error: unknown): NextResponse {
  if (error instanceof ModerationError) {
    return jsonNoStore(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      { status: error.status }
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "治理操作处理失败，请稍后重试",
      },
    },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}
