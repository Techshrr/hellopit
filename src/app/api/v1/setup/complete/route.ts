import { z } from "zod";
import {
  completeInitialAdminSetup,
  getIdentityDeps,
  resolveAccountIdByPublicId,
} from "@/modules/identity";
import { appendModerationLog, getModerationDb } from "@/modules/moderation";
import { jsonNoStore, setSessionCookie } from "@/shared/security";
import {
  enforceCsrf,
  extractRequestMeta,
  handleAuthRouteError,
  parseJsonBody,
} from "../../auth/_lib";

export const dynamic = "force-dynamic";

const completeSetupSchema = z.object({
  setupToken: z.string().trim().min(16, "请输入有效的一次性初始化凭证").max(256),
  username: z.string().trim().min(3, "用户名至少 3 个字符").max(20, "用户名最多 20 个字符"),
  password: z.string().min(10, "超级管理员密码至少需要 10 位").max(128),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, completeSetupSchema);
  if ("response" in parsed) return parsed.response;

  const meta = extractRequestMeta(request);
  const deps = getIdentityDeps();

  try {
    const result = await completeInitialAdminSetup(
      { db: deps.db, redis: deps.redis, clock: deps.clock },
      {
        setupToken: parsed.data.setupToken,
        username: parsed.data.username,
        password: parsed.data.password,
        remoteIp: meta.remoteIp ?? undefined,
        userAgent: meta.userAgent ?? undefined,
      }
    );

    const adminInternalId = await resolveAccountIdByPublicId(deps.db, result.user.publicId);

    if (adminInternalId && adminInternalId > 0) {
      await appendModerationLog(getModerationDb(), {
        actorAccountId: adminInternalId,
        actorRole: "admin",
        action: "system_bootstrap_admin_created",
        targetType: "account",
        targetPublicId: result.user.publicId,
        afterState: JSON.stringify({
          username: result.user.username,
          role: "admin",
          trustLevel: 7,
          isBootstrapAdmin: true,
        }),
        reason: "首次安装消费一次性凭证完成 Super Admin 创建",
      });
    }

    const response = jsonNoStore(
      {
        ok: true,
        user: result.user,
        sessionPublicId: result.sessionPublicId,
      },
      { status: 201 }
    );
    setSessionCookie(response, result.rawToken, result.expiresAt);
    return response;
  } catch (error) {
    return handleAuthRouteError(error);
  }
}
