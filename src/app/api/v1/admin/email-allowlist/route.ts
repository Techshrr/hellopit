import { z } from "zod";
import { enforceCsrf, handleAuthRouteError, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  addEmailDomainAllowlistEntry,
  getIdentityDeps,
  IdentityError,
  listEmailDomainAllowlist,
} from "@/modules/identity";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdmin } from "../_lib";

export const dynamic = "force-dynamic";

const addAllowlistSchema = z.object({
  domain: z.string().trim().min(1).max(255),
  allowSubdomains: z.boolean().optional(),
  note: z.string().trim().max(240).optional(),
  reason: z.string().trim().min(2).max(500),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const data = await listEmailDomainAllowlist(getIdentityDeps().db, 50);
    return jsonNoStore(data, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, addAllowlistSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const deps = getIdentityDeps();
    const entry = await addEmailDomainAllowlistEntry(
      { db: deps.db, redis: deps.redis, clock: deps.clock },
      {
        actorAccountId: guard.actor.accountId,
        actorUsername: guard.actorUsername,
        domain: parsed.data.domain,
        allowSubdomains: parsed.data.allowSubdomains,
        note: parsed.data.note,
        reason: parsed.data.reason,
      }
    );

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: "email_allowlist_add",
      targetType: "email_allowlist",
      targetPublicId: entry.normalizedDomain.slice(0, 32),
      afterState: JSON.stringify({
        normalizedDomain: entry.normalizedDomain,
        allowSubdomains: entry.allowSubdomains,
      }),
      reason: parsed.data.reason,
    });

    return jsonNoStore({ entry }, { status: 201 });
  } catch (error) {
    if (error instanceof IdentityError) {
      return handleAuthRouteError(error);
    }
    return handleAuthRouteError(error);
  }
}
