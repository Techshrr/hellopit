"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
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
    <form onSubmit={handleSubmit} className="space-y-4">
      {!systemInitialized ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
          系统尚未初始化，请先前往
          <Link href="/setup" className="ml-1 font-semibold underline">
            首次安装引导页面
          </Link>
          。
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div>
        <label
          htmlFor="login-email"
          className="block text-xs font-medium text-[var(--hp-text-secondary)]"
        >
          {zhCN.auth.emailLabel}
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="hp-input mt-1.5 h-10 px-3"
        />
      </div>

      <div>
        <div className="flex items-center justify-between">
          <label
            htmlFor="login-password"
            className="block text-xs font-medium text-[var(--hp-text-secondary)]"
          >
            登录密码
          </label>
          <Link
            href="/reset-password"
            className="text-xs text-[var(--hp-accent)] hover:underline"
          >
            {zhCN.auth.forgotPasswordLink}
          </Link>
        </div>
        <input
          id="login-password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          placeholder="请输入登录密码"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="hp-input mt-1.5 h-10 px-3"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="hp-btn hp-btn-primary h-10 w-full text-sm"
      >
        {submitting ? "登录中..." : zhCN.auth.submitLogin}
      </button>

      <div className="relative py-1">
        <div className="absolute inset-0 flex items-center" aria-hidden="true">
          <div className="w-full border-t border-[var(--hp-border)]" />
        </div>
        <div className="relative flex justify-center text-[11px]">
          <span className="bg-[var(--hp-surface)] px-2.5 text-[var(--hp-text-muted)]">
            第三方快捷登录
          </span>
        </div>
      </div>

      <a
        href="/api/v1/auth/github/start?intent=login"
        className="hp-btn hp-btn-secondary h-10 w-full text-xs"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
        </svg>
        <span>{zhCN.auth.githubLoginButton}</span>
      </a>

      <div className="flex items-center justify-between pt-1 text-xs text-[var(--hp-text-muted)]">
        <span>
          还没有账号？
          <Link href="/register" className="ml-1 font-medium text-[var(--hp-accent)] hover:underline">
            立即注册
          </Link>
        </span>
        <Link href="/legal" className="hover:text-[var(--hp-text)] hover:underline">
          法律与隐私条款
        </Link>
      </div>
    </form>
  );
}
