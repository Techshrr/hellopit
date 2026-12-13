"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { zhCN } from "@/shared/copy/zh-CN";

export interface RegisterFormProps {
  turnstileMode: "fake" | "cloudflare";
  turnstileSiteKey?: string;
  registrationMode?: "open" | "invite_only";
}

export function RegisterForm({
  turnstileMode,
  turnstileSiteKey,
  registrationMode = "open",
}: RegisterFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [turnstileToken, setTurnstileToken] = useState(
    turnstileMode === "fake" ? "local-dev-pass" : ""
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          username,
          password,
          turnstileToken,
          ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "注册失败，请检查填写内容");
        return;
      }

      router.push("/verify-email");
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div>
        <label htmlFor="reg-username" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
          {zhCN.auth.usernameLabel}
        </label>
        <input
          id="reg-username"
          name="username"
          type="text"
          required
          minLength={3}
          maxLength={20}
          pattern="[A-Za-z0-9_]{3,20}"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
        />
      </div>

      <div>
        <label htmlFor="reg-email" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
          {zhCN.auth.emailLabel}
        </label>
        <input
          id="reg-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
        />
      </div>

      <div>
        <label htmlFor="reg-password" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
          {zhCN.auth.passwordLabel}
        </label>
        <input
          id="reg-password"
          name="password"
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
        />
      </div>

      {registrationMode === "invite_only" ? (
        <div>
          <label htmlFor="reg-invite-code" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
            一次性邀请码（当前仅开放邀请注册）
          </label>
          <input
            id="reg-invite-code"
            name="inviteCode"
            type="text"
            required
            maxLength={64}
            placeholder="例如 HP-XXXXXXXX"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 font-mono text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </div>
      ) : null}

      <div>
        <label htmlFor="reg-turnstile" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
          {zhCN.auth.turnstileLabel}
        </label>
        {turnstileMode === "cloudflare" && turnstileSiteKey ? (
          <div
            className="cf-turnstile mt-1"
            data-sitekey={turnstileSiteKey}
          />
        ) : null}
        <input
          id="reg-turnstile"
          name="turnstileToken"
          type="text"
          required
          value={turnstileToken}
          onChange={(e) => setTurnstileToken(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-300 bg-neutral-50 px-3 py-1.5 text-xs text-neutral-700 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
      >
        {submitting ? "提交中..." : zhCN.auth.submitRegister}
      </button>

      <div className="text-right text-xs text-neutral-600 dark:text-neutral-400">
        <Link href="/login" className="hover:underline">
          {zhCN.auth.goToLogin}
        </Link>
      </div>
    </form>
  );
}
