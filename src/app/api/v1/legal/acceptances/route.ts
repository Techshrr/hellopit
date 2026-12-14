import { z } from "zod";
import {
  enforceCsrf,
  extractRequestMeta,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { recordLegalAcceptances } from "@/modules/legal";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import { handleLegalRouteError } from "../_lib";

export const dynamic = "force-dynamic";

const acceptanceSchema = z.object({
  actionContext: z
    .enum(["registration", "major_reacceptance", "merchant_onboarding", "trade_action"])
    .default("major_reacceptance"),
  merchantId: z.number().int().positive().nullable().optional(),
  items: z
    .array(
      z.object({
        slug: z.string().trim().min(1).max(64),
        version: z.string().trim().min(1).max(32),
        locale: z.string().trim().max(16).optional(),
      })
    )
    .min(1)
    .max(20),
  optionalConsents: z
    .array(
      z.object({
        category: z.enum(["cookie_preferences", "product_updates_marketing", "analytics"]),
        granted: z.boolean(),
        locale: z.string().trim().max(16).optional(),
      })
    )
    .optional(),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  // 重大修订签署在放行清单内，且允许因邮箱域失格而处于恢复会话的用户完成合规留痕
  const authRes = await requireVerifiedMember(request, {
    allowDisallowedEmailDomainForRecovery: true,
  });
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, acceptanceSchema);
  if ("response" in parsed) return parsed.response;

  const meta = extractRequestMeta(request);

  try {
    const result = await recordLegalAcceptances(
      { db: getDb() },
      {
        accountId: authRes.auth.accountId,
        merchantId: parsed.data.merchantId ?? null,
        actionContext: parsed.data.actionContext ?? "major_reacceptance",
        items: parsed.data.items,
        ipAddress: meta.remoteIp,
        userAgent: meta.userAgent,
        optionalConsents: parsed.data.optionalConsents,
      }
    );
    return jsonNoStore({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
