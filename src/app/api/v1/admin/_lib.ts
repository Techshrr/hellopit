import { NextResponse } from "next/server";
import { requireVerifiedMember } from "@/app/api/v1/auth/_lib";
import { handleModerationRouteError } from "@/app/api/v1/moderation/_lib";
import { getIdentityDeps, isSessionReauthenticated } from "@/modules/identity";
import { type ModerationActor } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";

export const handleAdminRouteError = handleModerationRouteError;

export async function requireVerifiedAdmin(
  request: Request
): Promise<
  | {
      actor: ModerationActor;
      accountPublicId: string;
      actorUsername: string;
      sessionPublicId: string;
    }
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
    sessionPublicId: authRes.auth.sessionPublicId,
  };
}

/**
 * 超高敏 Admin 写操作重验证守卫（如移出邮箱域名白名单、切换商家经营态、失联 Owner 恢复）：
 * 要求已登录的 Admin 会话在 TTL 内完成 `/api/v1/auth/reauthenticate` 密码重验证，否则返回 403 REAUTH_REQUIRED。
 */
export async function requireVerifiedAdminReauthenticated(
  request: Request
): Promise<
  | {
      actor: ModerationActor;
      accountPublicId: string;
      actorUsername: string;
      sessionPublicId: string;
    }
  | { response: NextResponse }
> {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard;

  const reauthed = await isSessionReauthenticated(
    getIdentityDeps(),
    guard.sessionPublicId
  );
  if (!reauthed) {
    return {
      response: jsonNoStore(
        {
          error: {
            code: "REAUTH_REQUIRED",
            message: "执行高敏管理操作前请先完成身份重新验证",
          },
        },
        { status: 403 }
      ),
    };
  }

  return guard;
}
