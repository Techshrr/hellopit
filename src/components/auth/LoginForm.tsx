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
        setError(payload.error?.message ?? "登录失败，请检查输入信息");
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
        <div className="rounded border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          系统尚未创建首位 Super Admin，
          <Link href="/setup" className="ml-1 font-medium underline">
            前往初始化向导 (/setup)
          </Link>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div>
        <label htmlFor="login-email" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
          邮箱地址（管理员可使用用户名）
        </label>
        <input
          id="login-email"
          name="email"
          type="text"
          required
          autoComplete="username"
          placeholder="member@example.com 或管理员用户名"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
        />
        <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
          普通账户须使用受中央白名单允许的邮箱登录；管理员用户名通道仅开放给已授权的 Admin 角色。
        </p>
      </div>

      <div>
        <label htmlFor="login-password" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
          {zhCN.auth.passwordLabel}
        </label>
        <input
          id="login-password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
      >
        {submitting ? "登录中..." : zhCN.auth.submitLogin}
      </button>

      <div className="border-t border-neutral-100 pt-3 dark:border-neutral-800">
        <a
          href="/api/v1/auth/github/start?intent=login"
          className="flex w-full items-center justify-center rounded border border-neutral-300 px-4 py-2 text-xs font-medium text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          {zhCN.auth.githubLoginButton}
        </a>
      </div>

      <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
        <Link href="/reset-password" className="hover:underline">
          忘记密码？
        </Link>
        <Link href="/register" className="hover:underline">
          还没有账号？去注册
        </Link>
      </div>
    </form>
  );
}
