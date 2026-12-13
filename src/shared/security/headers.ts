import { NextResponse } from "next/server";

export const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
};

export function jsonNoStore<T>(
  data: T,
  init: { status?: number; headers?: Record<string, string> } = {}
): NextResponse<T> {
  return NextResponse.json(data, {
    status: init.status ?? 200,
    headers: {
      ...NO_STORE_HEADERS,
      ...init.headers,
    },
  });
}
