import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getOrCreateEmailPreferences,
  NotificationError,
  updateEmailPreferences,
} from "@/modules/notification";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  communityActivityEnabled: z.boolean().optional(),
  tradeUpdatesEnabled: z.boolean().optional(),
  productUpdatesEnabled: z.boolean().optional(),
  disableAllOptional: z.boolean().optional(),
  mandatory: z.boolean().optional(),
  categories: z.array(z.string().max(64)).max(20).optional(),
});

function handleNotificationRouteError(error: unknown) {
  if (error instanceof NotificationError) {
    return jsonNoStore(
      { error: { code: error.code, message: error.message } },
      { status: error.status }
    );
  }
  return jsonNoStore(
    { error: { code: "INTERNAL_ERROR", message: "邮件偏好操作失败，请稍后重试" } },
    { status: 500 }
  );
}

export async function GET(request: Request) {
  const authRes = await requireVerifiedMember(request, {
    allowDisallowedEmailDomainForRecovery: true,
  });
  if ("response" in authRes) return authRes.response;

  try {
    const preferences = await getOrCreateEmailPreferences(
      getDb(),
      authRes.auth.accountId
    );
    return jsonNoStore(
      {
        preferences,
        mandatoryCategories: ["mandatory"],
      },
      { status: 200 }
    );
  } catch (error) {
    return handleNotificationRouteError(error);
  }
}

export async function PUT(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request, {
    allowDisallowedEmailDomainForRecovery: true,
  });
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, updateSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const preferences = await updateEmailPreferences(
      { db: getDb() },
      authRes.auth.accountId,
      parsed.data
    );
    return jsonNoStore({ preferences }, { status: 200 });
  } catch (error) {
    return handleNotificationRouteError(error);
  }
}
