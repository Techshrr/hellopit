import { z } from "zod";
import { requireVerifiedAdmin } from "@/app/api/v1/admin/_lib";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import {
  listJurisdictionPolicies,
  upsertJurisdictionPolicy,
} from "@/modules/legal";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const upsertSchema = z.object({
  countryCode: z.string().trim().min(2).max(2),
  individualMerchantEnabled: z.boolean(),
  businessMerchantEnabled: z.boolean(),
  tradeEnabled: z.boolean(),
  minimumAge: z.number().int().min(13).max(120).nullable().optional(),
  privacyRequestSlaDays: z.number().int().min(1).max(365).nullable().optional(),
  notes: z.string().max(2000).optional(),
  reason: z.string().trim().min(2).max(500),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const policies = await listJurisdictionPolicies(getDb());
    return jsonNoStore({ policies }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, upsertSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const { previous, current } = await upsertJurisdictionPolicy(
      { db: getDb() },
      {
        countryCode: parsed.data.countryCode,
        individualMerchantEnabled: parsed.data.individualMerchantEnabled,
        businessMerchantEnabled: parsed.data.businessMerchantEnabled,
        tradeEnabled: parsed.data.tradeEnabled,
        minimumAge: parsed.data.minimumAge ?? null,
        privacyRequestSlaDays: parsed.data.privacyRequestSlaDays ?? null,
        notes: parsed.data.notes ?? "",
      }
    );

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "jurisdiction_policy_upsert",
      targetType: "jurisdiction",
      targetPublicId: current.countryCode,
      beforeState: previous ? JSON.stringify(previous) : undefined,
      afterState: JSON.stringify(current),
      reason: parsed.data.reason,
    });

    return jsonNoStore({ ok: true, policy: current }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
