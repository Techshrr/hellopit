import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import {
  adminClearTrustLevelOverride,
  adminGetAccountTrustLevel,
  adminSetTrustLevelOverride,
  getModerationDb,
} from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";
import { handleAdminRouteError, requireVerifiedAdmin } from "../../../_lib";

export const dynamic = "force-dynamic";

const setOverrideSchema = z.object({
  targetLevel: z.number().int().min(0).max(7),
  reason: z.string().trim().min(2).max(500),
});

const clearOverrideSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const { publicId } = await context.params;

  try {
    const data = await adminGetAccountTrustLevel(
      getModerationDb(),
      guard.actor,
      decodeURIComponent(publicId)
    );
    return jsonNoStore(data, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, setOverrideSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;

  try {
    const result = await adminSetTrustLevelOverride(getModerationDb(), guard.actor, {
      targetIdentifier: decodeURIComponent(publicId),
      targetLevel: parsed.data.targetLevel,
      reason: parsed.data.reason,
    });
    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const parsed = await parseJsonBody(request, clearOverrideSchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;

  try {
    const result = await adminClearTrustLevelOverride(getModerationDb(), guard.actor, {
      targetIdentifier: decodeURIComponent(publicId),
      reason: parsed.data.reason,
    });
    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    return handleAdminRouteError(error);
  }
}
