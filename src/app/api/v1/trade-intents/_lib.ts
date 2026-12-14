import { NextResponse } from "next/server";
import { MarketplaceError } from "@/modules/marketplace";
import { jsonNoStore } from "@/shared/security";

export function handleMarketplaceRouteError(error: unknown, fallbackMessage: string): NextResponse {
  if (error instanceof MarketplaceError) {
    return jsonNoStore(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
        ...(error.details ?? {}),
      },
      { status: error.status }
    );
  }
  return jsonNoStore(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: fallbackMessage,
      },
    },
    { status: 500 }
  );
}
