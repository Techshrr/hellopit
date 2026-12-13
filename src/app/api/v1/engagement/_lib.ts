import { NextResponse } from "next/server";
import { EngagementError } from "@/modules/engagement";
import { jsonNoStore, NO_STORE_HEADERS } from "@/shared/security";

export function handleEngagementRouteError(error: unknown): NextResponse {
  if (error instanceof EngagementError) {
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
        message: "服务器内部错误，请稍后重试",
      },
    },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}
