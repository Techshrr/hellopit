import { NextResponse } from "next/server";
import { resolvePublicProfileByUsername } from "@/modules/identity";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ username: string }> }
) {
  const { username } = await context.params;
  const decoded = decodeURIComponent(username);
  const resolution = await resolvePublicProfileByUsername(getDb(), decoded);

  if (resolution.kind === "not_found") {
    return NextResponse.json(
      { error: { code: "USER_NOT_FOUND", message: "用户不存在" } },
      { status: 404 }
    );
  }

  if (resolution.kind === "alias_redirect") {
    const targetUrl = new URL(
      `/api/v1/users/${encodeURIComponent(resolution.canonicalUsername)}`,
      getEnv().APP_URL
    ).toString();
    return NextResponse.redirect(targetUrl, 308);
  }

  return NextResponse.json(resolution, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
