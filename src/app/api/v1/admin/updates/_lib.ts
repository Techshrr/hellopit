import { NextResponse } from "next/server";
import { UpdaterError } from "@/modules/updater";
import { NO_STORE_HEADERS } from "@/shared/security";

export function handleUpdateRouteError(error: unknown, fallbackMessage: string) {
  if (error instanceof UpdaterError) {
    return NextResponse.json(
      { ok: false, error: { code: error.code, message: error.message } },
      { status: error.status, headers: NO_STORE_HEADERS }
    );
  }
  const msg = error instanceof Error ? error.message : fallbackMessage;
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: msg } },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}
