import { getPublicSiteBranding, getPublicSiteSettings } from "@/shared/branding";
import { getDb } from "@/shared/db";
import { getRedis } from "@/shared/redis";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = getDb();
  const redis = getRedis();
  const [settings, branding] = await Promise.all([
    getPublicSiteSettings(db, redis),
    getPublicSiteBranding(db, redis),
  ]);
  return jsonNoStore({ settings, branding }, { status: 200 });
}
