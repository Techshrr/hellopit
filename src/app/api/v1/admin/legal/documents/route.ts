import { z } from "zod";
import { requireVerifiedAdmin } from "@/app/api/v1/admin/_lib";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import {
  listPublicLegalDocuments,
  publishLegalDocumentVersion,
} from "@/modules/legal";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const publishVersionSchema = z.object({
  slug: z.string().trim().min(1).max(64),
  version: z.string().trim().min(1).max(32),
  locale: z.enum(["zh-CN", "en"]).default("zh-CN"),
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(1000),
  bodyMarkdown: z.string().trim().min(1).max(100_000),
  isMajorRevision: z.boolean().default(false),
  effectiveAt: z.string().datetime().optional(),
  reason: z.string().trim().min(2).max(500),
});

export async function GET(request: Request) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const { searchParams } = new URL(request.url);
  const locale = searchParams.get("locale") ?? "zh-CN";

  try {
    const documents = await listPublicLegalDocuments(getDb(), { locale });
    return jsonNoStore({ documents }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, publishVersionSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const created = await publishLegalDocumentVersion(
      { db: getDb() },
      {
        actorAccountId: guard.actor.accountId,
        slug: parsed.data.slug,
        version: parsed.data.version,
        locale: parsed.data.locale ?? "zh-CN",
        title: parsed.data.title,
        summary: parsed.data.summary,
        bodyMarkdown: parsed.data.bodyMarkdown,
        isMajorRevision: parsed.data.isMajorRevision ?? false,
        effectiveAt: parsed.data.effectiveAt
          ? new Date(parsed.data.effectiveAt)
          : undefined,
      }
    );

    await appendModerationLog(getModerationDb(), {
      actorAccountId: guard.actor.accountId,
      actorRole: "admin",
      action: created.isMajorRevision
        ? "legal_document_major_publish"
        : "legal_document_publish",
      targetType: "legal_document",
      targetPublicId: created.publicId,
      afterState: JSON.stringify({
        slug: created.slug,
        version: created.version,
        locale: created.locale,
        contentSha256: created.contentSha256,
        isMajorRevision: created.isMajorRevision,
      }),
      reason: parsed.data.reason,
    });

    return jsonNoStore({ version: created }, { status: 201 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
