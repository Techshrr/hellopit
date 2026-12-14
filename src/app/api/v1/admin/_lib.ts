import { NextResponse } from "next/server";
import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleModerationRouteError } from "@/app/api/v1/moderation/_lib";
import { type ModerationActor } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";

export const handleAdminRouteError = handleModerationRouteError;

export async function requireVerifiedAdmin(
  request: Request
): Promise<
  | { actor: ModerationActor; accountPublicId: string; actorUsername: string }
  | { response: NextResponse }
> {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) {
    return { response: authRes.response };
  }

  if (authRes.auth.user.role !== "admin") {
    return {
      response: jsonNoStore(
        {
          error: {
            code: "ADMIN_REQUIRED",
            message: "仅 Admin 可执行该管理操作",
          },
        },
        { status: 403 }
      ),
    };
  }

  return {
    actor: {
      accountId: authRes.auth.accountId,
      role: "admin",
    },
    accountPublicId: authRes.auth.user.publicId,
    actorUsername: authRes.auth.user.username,
  };
}
