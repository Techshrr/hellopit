"use client";

import { useState, type FormEvent } from "react";
import type { PrivacyRequestType, PublicPrivacyRequestView } from "@/modules/legal";

export interface PrivacyRequestsClientProps {
  isAuthenticated: boolean;
  initialRequests: PublicPrivacyRequestView[];
  initialVerifyToken?: string | null;
}

const REQUEST_TYPE_OPTIONS: Array<{ value: PrivacyRequestType; label: string }> = [
  { value: "export", label: "个人数据可携带导出（JSON 脱敏包）" },
  { value: "access", label: "个人数据访问查阅" },
  { value: "rectification", label: "个人资料更正申请" },
  { value: "erasure", label: "法定删除与账户注销" },
  { value: "complaint", label: "隐私合规投诉或复议" },
];

export function PrivacyRequestsClient({
  isAuthenticated,
  initialRequests,
  initialVerifyToken,
}: PrivacyRequestsClientProps) {
  const [requests, setRequests] = useState<PublicPrivacyRequestView[]>(initialRequests);
  const [requestType, setRequestType] = useState<PrivacyRequestType>("export");
  const [countryCode, setCountryCode] = useState("");
  const [details, setDetails] = useState("");
  const [publicEmail, setPublicEmail] = useState("");
  const [verifyToken, setVerifyToken] = useState(initialVerifyToken ?? "");
  const [lookupId, setLookupId] = useState("");
  const [lookupReceipt, setLookupReceipt] = useState("");
  const [lookupResult, setLookupResult] = useState<PublicPrivacyRequestView | null>(null);
  const [receiptNotice, setReceiptNotice] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleAuthenticatedSubmit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/v1/legal/privacy-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestType,
          countryCode: countryCode.trim() ? countryCode.trim().toUpperCase() : null,
          details,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        request?: PublicPrivacyRequestView;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.request) {
        setError(data.error?.message ?? "提交隐私请求失败");
        return;
      }
      setRequests((prev) => [data.request!, ...prev]);
      setDetails("");
      setNotice(`已受理隐私请求：${data.request.publicId}（交付渠道：${data.request.deliveryChannel}）`);
    } finally {
      setBusy(false);
    }
  }

  async function handlePublicSubmit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    setReceiptNotice(null);
    setBusy(true);
    try {
      const res = await fetch("/api/v1/legal/privacy-requests/public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: publicEmail.trim(),
          requestType,
          countryCode: countryCode.trim() ? countryCode.trim().toUpperCase() : null,
          details,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        request?: PublicPrivacyRequestView;
        emailVerificationSent?: boolean;
        trackingReceiptCode?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.request) {
        setError(data.error?.message ?? "提交受控公开隐私请求失败");
        return;
      }
      if (data.emailVerificationSent) {
        setNotice(`已向白名单邮箱发送一次性身份核验邮件，请查收并完成确认（单号：${data.request.publicId}）。`);
      } else {
        setReceiptNotice(
          `您的邮箱域名当前不在自动发信白名单内，系统未发送任何外发邮件，已直接转入人工合规交付通道。单号：${data.request.publicId}，一次性跟踪凭据：${data.trackingReceiptCode ?? ""}`
        );
      }
      setDetails("");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyToken(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/v1/legal/privacy-requests/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: verifyToken.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        request?: PublicPrivacyRequestView;
        trackingReceiptCode?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.request) {
        setError(data.error?.message ?? "核验失败");
        return;
      }
      setLookupResult(data.request);
      setReceiptNotice(
        `身份核验已确认（单号：${data.request.publicId}）。请妥善保存后续状态查询凭据：${data.trackingReceiptCode ?? ""}`
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleLookupStatus(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/v1/legal/privacy-requests/public/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestPublicId: lookupId.trim(),
          receiptCode: lookupReceipt.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        request?: PublicPrivacyRequestView;
        error?: { message?: string };
      };
      if (!res.ok || !data.request) {
        setError(data.error?.message ?? "查询失败");
        return;
      }
      setLookupResult(data.request);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 text-xs">
      {notice ? (
        <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
          {notice}
        </div>
      ) : null}
      {receiptNotice ? (
        <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 font-mono text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          {receiptNotice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {isAuthenticated ? (
        <section className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            已登录账户隐私请求与数据导出
          </h2>
          <p className="text-neutral-500 dark:text-neutral-400">
            即使您的邮箱域名被移出白名单处于受控恢复态，或正在重签最新服务条款期间，仍可随时提交访问、导出或删除请求；导出包下载前需近期身份重认证。
          </p>
          <form onSubmit={handleAuthenticatedSubmit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              value={requestType}
              onChange={(e) => setRequestType(e.target.value as PrivacyRequestType)}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
            >
              {REQUEST_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              maxLength={2}
              placeholder="适用国家/地区代码（可选，如 SG / US）"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1.5 uppercase dark:border-neutral-700 dark:bg-neutral-950"
            />
            <textarea
              rows={2}
              placeholder="请补充请求说明或需更正的字段说明（可选）"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1.5 sm:col-span-2 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 sm:w-fit dark:bg-neutral-100 dark:text-neutral-900"
            >
              提交本人隐私请求
            </button>
          </form>

          <div className="space-y-2 pt-2">
            {requests.length === 0 ? (
              <p className="text-neutral-500">暂无本人隐私请求记录。</p>
            ) : (
              requests.map((item) => (
                <div
                  key={item.publicId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-3 py-2 dark:border-neutral-800"
                >
                  <div>
                    <div className="font-medium text-neutral-900 dark:text-neutral-100">
                      {item.publicId} · {item.requestType} · 状态：{item.status}
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      交付方式：{item.deliveryChannel}
                      {item.resolutionSummary ? ` · 摘要：${item.resolutionSummary}` : ""}
                    </div>
                  </div>
                  {item.exportStatus === "ready" ? (
                    <a
                      href={`/api/v1/legal/privacy-requests/${encodeURIComponent(item.publicId)}/export`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded border border-neutral-300 px-2.5 py-1 text-[11px] font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                    >
                      受保护下载导出包
                    </a>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </section>
      ) : (
        <section className="space-y-4 rounded border border-neutral-200 p-4 dark:border-neutral-800">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            无法登录 / 失白名单邮箱用户独立隐私请求入口
          </h2>
          <p className="text-neutral-500 dark:text-neutral-400">
            若您的原邮箱域名已不再支持自动发信或账号无法登录，请在此提交请求；非白名单域名绝不发送自动邮件，将分配一次性跟踪凭据转入人工合规交付。
          </p>
          <form onSubmit={handlePublicSubmit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="email"
              required
              placeholder="关联账户邮箱地址"
              value={publicEmail}
              onChange={(e) => setPublicEmail(e.target.value)}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <select
              value={requestType}
              onChange={(e) => setRequestType(e.target.value as PrivacyRequestType)}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
            >
              {REQUEST_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              placeholder="请求说明及替代核验联系方式说明"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1.5 sm:col-span-2 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 sm:w-fit dark:bg-neutral-100 dark:text-neutral-900"
            >
              提交受控隐私请求
            </button>
          </form>
        </section>
      )}

      <section className="grid grid-cols-1 gap-4 rounded border border-neutral-200 p-4 sm:grid-cols-2 dark:border-neutral-800">
        <form onSubmit={handleVerifyToken} className="space-y-2">
          <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">
            确认邮件核验 Token
          </h3>
          <input
            type="text"
            placeholder="粘贴邮件中的一次性 verifyToken"
            value={verifyToken}
            onChange={(e) => setVerifyToken(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy || verifyToken.trim().length < 16}
            className="rounded border border-neutral-300 px-3 py-1 font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            确认核验
          </button>
        </form>

        <form onSubmit={handleLookupStatus} className="space-y-2">
          <h3 className="font-semibold text-neutral-900 dark:text-neutral-100">
            凭跟踪凭据查询公开请求状态
          </h3>
          <input
            type="text"
            placeholder="请求单号 (Public ID)"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            placeholder="跟踪凭据 (Receipt Code)"
            value={lookupReceipt}
            onChange={(e) => setLookupReceipt(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy || !lookupId.trim() || !lookupReceipt.trim()}
            className="rounded border border-neutral-300 px-3 py-1 font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            查询处理进度
          </button>
          {lookupResult ? (
            <div className="rounded bg-neutral-50 p-2 text-[11px] dark:bg-neutral-800/60">
              单号 {lookupResult.publicId} · 状态：{lookupResult.status} · 交付方式：
              {lookupResult.deliveryChannel}
              {lookupResult.resolutionSummary ? ` · ${lookupResult.resolutionSummary}` : ""}
            </div>
          ) : null}
        </form>
      </section>
    </div>
  );
}
