"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Checkbox,
  FormError,
  FormField,
  Input,
  PasswordInput,
  toast,
} from "@/components/ui";
import { zhCN } from "@/shared/copy/zh-CN";
import { TurnstileWidget } from "./TurnstileWidget";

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
  const legalCheckboxRef = useRef<HTMLButtonElement | null>(null);
  const [email, setEmail] = useState("");
  const [emailVerificationCode, setEmailVerificationCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [turnstileToken, setTurnstileToken] = useState(
    turnstileMode === "fake" ? "local-dev-pass" : ""
  );
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [acceptLegal, setAcceptLegal] = useState(false);
  const [legalError, setLegalError] = useState<string | null>(null);

  const [codeCountdown, setCodeCountdown] = useState(0);
  const [sendingCode, setSendingCode] = useState(false);
  const [codeNotice, setCodeNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (codeCountdown <= 0) return;
    const timer = setInterval(() => {
      setCodeCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [codeCountdown]);

  async function handleSendCode() {
    setError(null);
    setCodeNotice(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("请先输入有效的邮箱地址");
      return;
    }

    setSendingCode(true);
    try {
      const response = await fetch("/api/v1/auth/register/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        cooldownSeconds?: number;
        expiresInMinutes?: number;
        error?: { message?: string };
      };
      if (!response.ok) {
        setError(payload.error?.message ?? "验证码发送失败，请确认邮箱域名在允许范围内");
        return;
      }
      setCodeCountdown(payload.cooldownSeconds ?? 60);
      setCodeNotice(`验证码已发送至邮箱，${payload.expiresInMinutes ?? 10} 分钟内有效。`);
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSendingCode(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLegalError(null);

    if (password !== confirmPassword) {
      setError("两次输入的密码不一致，请核对后重试");
      return;
    }

    if (!acceptLegal) {
      const msg = "请先阅读并勾选同意《服务条款》《可接受使用政策》《隐私政策》与《Cookie 政策》";
      setLegalError(msg);
      setError(msg);
      legalCheckboxRef.current?.focus();
      return;
    }

    if (turnstileMode === "cloudflare" && !turnstileToken.trim()) {
      setError("请先完成人机安全验证后再提交注册");
      return;
    }

    if (!emailVerificationCode.trim()) {
      setError("请输入邮箱收到的 6 位验证码");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          emailVerificationCode: emailVerificationCode.trim(),
          username: username.trim(),
          password,
          turnstileToken,
          requireLegalConsent: true,
          acceptLegalConsent: acceptLegal,
          acceptTermsOfService: acceptLegal,
          acceptPrivacyPolicy: acceptLegal,
          ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        user?: { emailVerified?: boolean };
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "注册失败，请检查填写信息");
        if (turnstileMode === "cloudflare") {
          setTurnstileToken("");
          setTurnstileResetKey((prev) => prev + 1);
        }
        return;
      }

      toast.success("账号创建成功");
      if (payload.user?.emailVerified) {
        router.push("/");
      } else {
        router.push("/verify-email");
      }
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
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {codeNotice ? (
        <Alert variant="success" className="text-xs">
          {codeNotice}
        </Alert>
      ) : null}

      <FormField
        label={zhCN.auth.emailLabel}
        htmlFor="reg-email"
        description="为保障社区交流质量，目前仅支持已获准的常用邮箱服务商注册"
        required
      >
        <div className="flex gap-2">
          <Input
            id="reg-email"
            name="email"
            type="email"
            size="lg"
            required
            autoComplete="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="flex-1"
          />
          <Button
            type="button"
            variant="secondary"
            size="lg"
            loading={sendingCode}
            disabled={codeCountdown > 0}
            onClick={() => void handleSendCode()}
            className="shrink-0 text-xs tabular-nums"
          >
            {sendingCode
              ? "发送中..."
              : codeCountdown > 0
                ? `${codeCountdown} 秒后重发`
                : "发送验证码"}
          </Button>
        </div>
      </FormField>

      <FormField label="邮箱验证码" htmlFor="reg-email-code" required>
        <Input
          id="reg-email-code"
          name="emailVerificationCode"
          type="text"
          size="lg"
          inputMode="numeric"
          required
          maxLength={8}
          placeholder="6 位数字验证码"
          value={emailVerificationCode}
          onChange={(e) => setEmailVerificationCode(e.target.value)}
          className="font-mono tracking-widest"
        />
      </FormField>

      <FormField
        label={zhCN.auth.usernameLabel}
        htmlFor="reg-username"
        description="支持 3–20 位字母、数字或下划线"
        required
      >
        <Input
          id="reg-username"
          name="username"
          type="text"
          size="lg"
          required
          minLength={3}
          maxLength={20}
          pattern="[A-Za-z0-9_]{3,20}"
          autoComplete="username"
          placeholder="如 alice_dev"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label={zhCN.auth.passwordLabel} htmlFor="reg-password" required>
          <PasswordInput
            id="reg-password"
            name="password"
            size="lg"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            placeholder="至少 8 位字符"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </FormField>

        <FormField label="确认密码" htmlFor="reg-password-confirm" required>
          <PasswordInput
            id="reg-password-confirm"
            name="confirmPassword"
            size="lg"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            placeholder="再次输入密码"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </FormField>
      </div>

      {registrationMode === "invite_only" ? (
        <FormField label="注册邀请码" htmlFor="reg-invite-code" description="当前系统仅开放受邀注册" required>
          <Input
            id="reg-invite-code"
            name="inviteCode"
            type="text"
            size="lg"
            required
            maxLength={64}
            placeholder="例如 HP-XXXXXXXX"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            className="font-mono"
          />
        </FormField>
      ) : null}

      {turnstileMode === "cloudflare" ? (
        <FormField label="人机安全校验" required>
          {turnstileSiteKey ? (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              resetKey={turnstileResetKey}
              onVerify={(token) => setTurnstileToken(token)}
              onExpire={() => setTurnstileToken("")}
              onError={() => setError("人机安全校验组件异常，请重新勾选验证")}
            />
          ) : (
            <Alert variant="warning" className="text-xs">
              尚未配置 Cloudflare Turnstile 站点密钥，暂无法完成人机校验。
            </Alert>
          )}
        </FormField>
      ) : null}

      <div className="space-y-1.5 pt-1">
        <div className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[var(--hp-text-secondary)]">
          <Checkbox
            ref={legalCheckboxRef}
            id="reg-accept-legal"
            checked={acceptLegal}
            aria-invalid={legalError ? true : undefined}
            className="mt-1 shrink-0"
            onCheckedChange={(checked) => {
              const next = checked === true;
              setAcceptLegal(next);
              if (next) setLegalError(null);
            }}
          />
          <label htmlFor="reg-accept-legal" className="cursor-pointer select-none">
            我已阅读并同意
            <Link
              href="/legal/terms-of-service"
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="mx-0.5 font-medium text-[var(--hp-accent)] underline underline-offset-2 hover:text-[var(--hp-accent-hover)]"
            >
              《服务条款》
            </Link>
            与
            <Link
              href="/legal/acceptable-use-policy"
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="mx-0.5 font-medium text-[var(--hp-accent)] underline underline-offset-2 hover:text-[var(--hp-accent-hover)]"
            >
              《可接受使用政策》
            </Link>
            ，并已阅读了解
            <Link
              href="/legal/privacy-policy"
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="mx-0.5 font-medium text-[var(--hp-accent)] underline underline-offset-2 hover:text-[var(--hp-accent-hover)]"
            >
              《隐私政策》
            </Link>
            及
            <Link
              href="/legal/cookie-policy"
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="mx-0.5 font-medium text-[var(--hp-accent)] underline underline-offset-2 hover:text-[var(--hp-accent-hover)]"
            >
              《Cookie 政策》
            </Link>
            。
          </label>
        </div>
        {legalError ? <FormError>{legalError}</FormError> : null}
      </div>

      <Button type="submit" size="lg" loading={submitting} className="w-full">
        {submitting ? "正在提交注册..." : zhCN.auth.submitRegister}
      </Button>

      <div className="pt-1 text-right text-xs text-[var(--hp-text-muted)]">
        <Link href="/login" className="text-[var(--hp-accent)] hover:underline">
          {zhCN.auth.goToLogin}
        </Link>
      </div>
    </form>
  );
}
