"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  buttonVariants,
  FormField,
  GitHubBrandIcon,
  GoogleBrandIcon,
  Input,
  PasswordInput,
  Separator,
} from "@/components/ui";
import { cn } from "@/design-system";
import { zhCN } from "@/shared/copy/zh-CN";

interface LoginFormProps {
  systemInitialized?: boolean;
}

export function LoginForm({ systemInitialized = true }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "登录失败，请检查邮箱与密码是否正确");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {!systemInitialized ? (
        <Alert variant="warning" className="text-xs">
          尚未完成系统初始化，请先前往
          <Link href="/setup" className="ml-1 font-semibold underline">
            首次安装引导页面
          </Link>
          。
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <FormField label={zhCN.auth.emailLabel} htmlFor="login-email" required>
        <Input
          id="login-email"
          name="email"
          type="email"
          size="lg"
          required
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </FormField>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label
            htmlFor="login-password"
            className="block text-sm font-medium leading-snug text-[var(--hp-text-primary)]"
          >
            登录密码 <span className="text-[var(--hp-error-fg)]" aria-hidden="true">*</span>
          </label>
          <Link href="/reset-password" className="text-xs font-medium text-[var(--hp-accent)] hover:underline">
            {zhCN.auth.forgotPasswordLink}
          </Link>
        </div>
        <PasswordInput
          id="login-password"
          name="password"
          size="lg"
          required
          autoComplete="current-password"
          placeholder="请输入登录密码"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>

      <Button type="submit" size="lg" loading={submitting} className="w-full">
        {submitting ? "登录中..." : zhCN.auth.submitLogin}
      </Button>

      <div className="relative flex items-center gap-3 py-1">
        <Separator className="flex-1" />
        <span className="shrink-0 text-[11px] text-[var(--hp-text-muted)]">第三方快捷登录</span>
        <Separator className="flex-1" />
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <a
          href="/api/v1/auth/github/start?intent=login"
          className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "w-full text-xs")}
        >
          <GitHubBrandIcon size={16} />
          <span>{zhCN.auth.githubLoginButton}</span>
        </a>
        <a
          href="/api/v1/auth/google/start?intent=login"
          className={cn(buttonVariants({ variant: "secondary", size: "lg" }), "w-full text-xs")}
        >
          <GoogleBrandIcon size={16} />
          <span>{zhCN.auth.googleLoginButton}</span>
        </a>
      </div>

      <div className="flex items-center justify-between pt-1 text-xs text-[var(--hp-text-muted)]">
        <span>
          还没有账号？
          <Link href="/register" className="ml-1 font-medium text-[var(--hp-accent)] hover:underline">
            立即注册
          </Link>
        </span>
        <Link href="/legal" className="hover:text-[var(--hp-text-primary)] hover:underline">
          法律与隐私条款
        </Link>
      </div>
    </form>
  );
}
