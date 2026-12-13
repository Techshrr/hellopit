import { cookies } from "next/headers";
import {
  getIdentityDeps,
  resolveViewerAccess,
  type PublicSessionUser,
  type ViewerAccess,
} from "@/modules/identity";
import { getEnv } from "@/shared/env";

export async function getServerViewerAccess(): Promise<ViewerAccess> {
  const cookieStore = await cookies();
  const env = getEnv();
  const rawToken = cookieStore.get(env.AUTH_COOKIE_NAME)?.value;
  return resolveViewerAccess(getIdentityDeps(), rawToken);
}

/**
 * 公开页面使用的登录态解析：仅当用户已完成邮箱验证（verified）时返回公开视图身份，
 * 未验证账户严格按匿名访客降级（返回 null），禁止暴露私有数据。
 */
export async function getVerifiedPublicViewer(): Promise<PublicSessionUser | null> {
  const access = await getServerViewerAccess();
  if (access.state !== "verified") {
    return null;
  }
  return access.auth.user;
}
