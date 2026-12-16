"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  FormError,
  GitHubBrandIcon,
  GoogleBrandIcon,
  toast,
} from "@/components/ui";
import type { PendingOAuthSignupPreview } from "@/modules/identity";

export interface OAuthConsentFormProps {
  preview: PendingOAuthSignupPreview | null;
}

export function OAuthConsentForm({ preview }: OAuthConsentFormProps) {
  const router = useRouter();
  const checkboxRef = useRef<HTMLButtonElement | null>(null);
  const [acceptLegal, setAcceptLegal] = useState(false);
  const [legalError, setLegalError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  if (!preview) {
    return (
      <div className="space-y-4">
        <Alert variant="warning" className="text-xs">
          当前第三方授权注册确认已失效或超时（有效期 10 分钟），尚未创建社区账户。请返回登录页重新发起第三方授权。
        </Alert>
        <div className="flex items-center justify-between gap-3">
          <Link href="/login" className="text-xs font-medium text-[var(--hp-accent)] hover:underline">
            返回登录页面
          </Link>
          <Link href="/register" className="text-xs text-[var(--hp-text-muted)] hover:underline">
            使用邮箱注册
          </Link>
        </div>
      </div>
    );
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLegalError(null);

    if (!acceptLegal) {
      const msg = "请先阅读并勾选同意《服务条款》《可接受使用政策》《隐私政策》与《Cookie 政策》";
      setLegalError(msg);
      setError(msg);
      checkboxRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/oauth/complete-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          acceptLegalConsent: true,
          acceptTermsOfService: true,
          acceptPrivacyPolicy: true,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        user?: { emailVerified?: boolean };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(payload.error?.message ?? "完成第三方注册失败，请重试");
        return;
      }

      toast.success("已完成服务条款确认并创建账户");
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

  async function handleCancel() {
    setCancelling(true);
    try {
      await fetch("/api/v1/auth/oauth/complete-signup", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <form onSubmit={handleConfirm} className="space-y-4">
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <div className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/70 p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium text-[var(--hp-text-primary)]">
            {preview.provider === "google" ? (
              <>
                <GoogleBrandIcon size={16} />
                <span>{preview.login}</span>
              </>
            ) : (
              <>
                <GitHubBrandIcon size={16} />
                <span>{`@${preview.login}`}</span>
              </>
            )}
          </div>
          <Badge variant={preview.emailVerified ? "success" : "warning"}>
            {preview.emailVerified
              ? `${preview.provider === "google" ? "Google" : "GitHub"} 邮箱已验证`
              : "需登录后验证邮箱"}
          </Badge>
        </div>
        <div className="mt-2 font-mono text-[12px] text-[var(--hp-text-secondary)]">
          将关联邮箱：{preview.email}
        </div>
        <p className="mt-1 text-[11px] text-[var(--hp-text-muted)]">
          首次使用第三方登录注册 HelloPit 账户前，须明确确认以下全部社区与合规政策后方正式开户（默认信任等级 0 级）。
        </p>
      </div>

      <div className="space-y-1.5 pt-1">
        <div className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[var(--hp-text-secondary)]">
          <Checkbox
            ref={checkboxRef}
            id="oauth-accept-legal"
            checked={acceptLegal}
            aria-invalid={legalError ? true : undefined}
            className="mt-1 shrink-0"
            onCheckedChange={(checked) => {
              const next = checked === true;
              setAcceptLegal(next);
              if (next) setLegalError(null);
            }}
          />
          <label htmlFor="oauth-accept-legal" className="cursor-pointer select-none">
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

      <div className="space-y-2 pt-1">
        <Button type="submit" size="lg" loading={submitting} disabled={cancelling} className="w-full">
          {submitting ? "正在创建账户..." : "同意并完成注册"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="md"
          disabled={submitting || cancelling}
          onClick={handleCancel}
          className="w-full text-xs text-[var(--hp-text-muted)]"
        >
          {cancelling ? "正在取消..." : "取消并返回登录"}
        </Button>
      </div>
    </form>
  );
}
