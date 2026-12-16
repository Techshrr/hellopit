import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import type { PublicSessionUser } from "@/modules/identity";

export interface AuthenticatedSettingsViewer {
  accountId: number;
  sessionPublicId: string;
  tokenHash: string;
  user: PublicSessionUser;
}

/**
 * 账号设置各子页面的统一准入守卫：未登录跳转 /login，未验证邮箱跳转 /verify-email。
 */
export async function requireSettingsViewer(): Promise<AuthenticatedSettingsViewer> {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }
  return {
    accountId: access.auth.accountId,
    sessionPublicId: access.auth.sessionPublicId,
    tokenHash: access.auth.tokenHash,
    user: access.auth.user,
  };
}
