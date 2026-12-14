import { z } from "zod";
import { enforceCsrf, handleAuthRouteError, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  addEmailDomainAllowlistEntry,
  batchAddEmailDomainAllowlistEntries,
  getIdentityDeps,
  IdentityError,
  listEmailDomainAllowlist,
} from "@/modules/identity";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { requireVerifiedAdmin, requireVerifiedAdminReauthenticated } from "../_lib";

export const dynamic = "force-dynamic";

const singleAllowlistSchema = z.object({
  domain: z.string().trim().min(1).max(255),
  allowSubdomains: z.boolean().optional(),
  note: z.string().trim().max(240).optional(),
  reason: z.string().trim().min(2).max(500),
});

const batchAllowlistSchema = z.object({
  domains: z.array(z.string().trim().min(1).max(255)).min(1).max(100),
  allowSubdomains: z.boolean().optional(),
  note: z.string().trim().max(240).optional(),
  reason: z.string().trim().min(2).max(500),
});

const addAllowlistSchema = z.union([singleAllowlistSchema, batchAllowlistSchema]);

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  try {
    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? undefined;
    const statusParam = url.searchParams.get("status");
    const status =
      statusParam === "enabled" || statusParam === "disabled" || statusParam === "all"
        ? statusParam
        : "all";
    const limitRaw = Number(url.searchParams.get("limit") ?? "50");
    const auditLimit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(100, limitRaw) : 50;

    const data = await listEmailDomainAllowlist(getIdentityDeps().db, {
      q,
      status,
      auditLimit,
      entryLimit: 200,
    });
    return jsonNoStore(data, { status: 200 });
  } catch (error) {
    return handleAuthRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdminReauthenticated(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, addAllowlistSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const deps = getIdentityDeps();

    if ("domains" in parsed.data) {
      const batchRes = await batchAddEmailDomainAllowlistEntries(
        { db: deps.db, redis: deps.redis, clock: deps.clock },
        {
          actorAccountId: guard.actor.accountId,
          actorUsername: guard.actorUsername,
          domains: parsed.data.domains,
          allowSubdomains: parsed.data.allowSubdomains,
          note: parsed.data.note,
          reason: parsed.data.reason,
        }
      );

      for (const entry of batchRes.entries) {
        await appendModerationLog(getModerationDb(), {
          actorAccountId: guard.actor.accountId,
          actorRole: "admin",
          action: "email_allowlist_batch_add",
          targetType: "email_allowlist",
          targetPublicId: entry.normalizedDomain.slice(0, 32),
          afterState: JSON.stringify({
            normalizedDomain: entry.normalizedDomain,
            allowSubdomains: entry.allowSubdomains,
          }),
          reason: parsed.data.reason,
        });
      }

      return jsonNoStore(batchRes, { status: 201 });
    }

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
