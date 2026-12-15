import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { getRegistrationPolicy } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${zhCN.auth.registerTitle} — ${zhCN.site.name}`,
  description: zhCN.auth.registerDesc,
};

export default async function RegisterPage() {
  const db = getDb();
  const env = getEnv();
  const registrationPolicy = await getRegistrationPolicy(db);

  return (
    <AuthShell title={zhCN.auth.registerTitle} description={zhCN.auth.registerDesc}>
      <RegisterForm
        turnstileMode={env.TURNSTILE_MODE}
        turnstileSiteKey={env.TURNSTILE_SITE_KEY}
        registrationMode={registrationPolicy.mode}
      />
    </AuthShell>
  );
}
