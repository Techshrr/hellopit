import { z } from "zod";
import { enforceCsrf, handleAuthRouteError, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  getIdentityDeps,
  IdentityError,
  removeEmailDomainAllowlistEntry,
} from "@/modules/identity";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdminReauthenticated } from "../../_lib";

export const dynamic = "force-dynamic";

const removeAllowlistSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});

export async function DELETE(
  request: Request,
  context: { params: Promise<{ domain: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdminReauthenticated(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, removeAllowlistSchema);
  if ("response" in parsed) return parsed.response;

  const { domain } = await context.params;
  const decodedDomain = decodeURIComponent(domain);

  try {
    const deps = getIdentityDeps();
    const res = await removeEmailDomainAllowlistEntry(
      { db: deps.db, redis: deps.redis, clock: deps.clock },
      {
        actorAccountId: guard.actor.accountId,
        actorUsername: guard.actorUsername,
        domain: decodedDomain,
        reason: parsed.data.reason,
      }
    );

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "email_allowlist_disable",
      targetType: "email_allowlist",
      targetPublicId: res.normalizedDomain.slice(0, 32),
      beforeState: "enabled",
      afterState: "disabled",
      reason: parsed.data.reason,
    });

    return jsonNoStore(res, { status: 200 });
  } catch (error) {
    if (error instanceof IdentityError) {
      return handleAuthRouteError(error);
    }
    return handleAuthRouteError(error);
  }
}
