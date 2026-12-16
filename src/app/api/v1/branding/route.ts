import { getPublicSiteBranding } from "@/shared/branding";
import { getDb } from "@/shared/db";
import { getRedis } from "@/shared/redis";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET() {
  const branding = await getPublicSiteBranding(getDb(), getRedis());
  return jsonNoStore({ branding }, { status: 200 });
}
