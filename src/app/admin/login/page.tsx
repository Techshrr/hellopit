import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { AdminLoginForm } from "@/components/auth/AdminLoginForm";
import { AuthShell } from "@/components/auth/AuthShell";
import { getIdentityDeps, getSystemInitializationStatus } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `管理员登录 — ${zhCN.site.name}`,
  description: "HelloPit 超级管理员独立安全认证入口。",
};

export default async function AdminLoginPage() {
  const [access, initStatus] = await Promise.all([
    getServerViewerAccess(),
    getSystemInitializationStatus(getIdentityDeps().db, getIdentityDeps().clock),
  ]);

  if (access.state === "verified" && access.auth.user.role === "admin") {
    redirect("/admin");
  }

  return (
    <AuthShell
      title="管理员后台登录"
      badgeText="受限权限通道"
      description="本入口仅用于已授权超级管理员登录系统治理后台，服务端将严格核验管理员角色权限与高敏操作重验证。"
    >
      <AdminLoginForm systemInitialized={initStatus.initialized} />
    </AuthShell>
  );
}
