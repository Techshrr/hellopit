"use client";

import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  List,
  ListItem,
  NativeSelect,
  Textarea,
  toast,
} from "@/components/ui";
import { cn } from "@/design-system";
import type { PrivacyRequestType, PublicPrivacyRequestView } from "@/modules/legal";
import {
  formatPrivacyDeliveryChannel,
  formatPrivacyRequestStatus,
  formatPrivacyRequestType,
} from "@/shared/copy/labels";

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
      const msg = `已受理隐私请求：${data.request.publicId}（交付渠道：${formatPrivacyDeliveryChannel(data.request.deliveryChannel)}）`;
      setNotice(msg);
      toast.success("已受理隐私权利请求");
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
        setNotice(
          `已向白名单邮箱发送一次性身份核验邮件，请查收并完成确认（单号：${data.request.publicId}）。`
        );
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
    <div className="space-y-5 text-xs">
      {notice ? (
        <Alert variant="success" className="text-xs">
          {notice}
        </Alert>
      ) : null}
      {receiptNotice ? (
        <Alert variant="warning" className="font-mono text-xs">
          {receiptNotice}
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {isAuthenticated ? (
        <Card>
          <CardHeader>
            <CardTitle>已登录账户隐私请求与数据导出</CardTitle>
            <CardDescription>
              即使您的邮箱域名被移出白名单处于受控恢复态，或正在重签最新服务条款期间，仍可随时提交访问、导出或删除请求；导出包下载前需近期身份重认证。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleAuthenticatedSubmit} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <NativeSelect
                selectSize="sm"
                value={requestType}
                onChange={(e) => setRequestType(e.target.value as PrivacyRequestType)}
              >
                {REQUEST_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
              <Input
                type="text"
                size="sm"
                maxLength={2}
                placeholder="适用国家/地区代码（可选，如 SG / US）"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                className="uppercase"
              />
              <Textarea
                rows={2}
                placeholder="请补充请求说明或需更正的字段说明（可选）"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className="min-h-[60px] sm:col-span-2"
              />
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" loading={busy}>
                  提交本人隐私请求
                </Button>
              </div>
            </form>

            {requests.length === 0 ? (
              <EmptyState compact title="暂无请求记录" description="暂无本人隐私请求记录。" />
            ) : (
              <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
                {requests.map((item) => (
                  <ListItem key={item.publicId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--hp-text-primary)]">
                        <span className="font-mono">{item.publicId}</span>
                        <span>· {formatPrivacyRequestType(item.requestType)}</span>
                        <Badge variant="neutral">{formatPrivacyRequestStatus(item.status)}</Badge>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--hp-text-muted)]">
                        交付方式：{formatPrivacyDeliveryChannel(item.deliveryChannel)}
                        {item.resolutionSummary ? ` · 摘要：${item.resolutionSummary}` : ""}
                      </div>
                    </div>
                    {item.exportStatus === "ready" ? (
                      <a
                        href={`/api/v1/legal/privacy-requests/${encodeURIComponent(item.publicId)}/export`}
                        target="_blank"
                        rel="noreferrer"
                        className={cn(buttonVariants({ variant: "outline", size: "xs" }))}
                      >
                        受保护下载导出包
                      </a>
                    ) : null}
                  </ListItem>
                ))}
              </List>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>无法登录 / 失白名单邮箱用户独立隐私请求入口</CardTitle>
            <CardDescription>
              若您的原邮箱域名已不再支持自动发信或账号无法登录，请在此提交请求；非白名单域名绝不发送自动邮件，将分配一次性跟踪凭据转入人工合规交付。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePublicSubmit} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Input
                type="email"
                size="sm"
                required
                placeholder="关联账户邮箱地址"
                value={publicEmail}
                onChange={(e) => setPublicEmail(e.target.value)}
              />
              <NativeSelect
                selectSize="sm"
                value={requestType}
                onChange={(e) => setRequestType(e.target.value as PrivacyRequestType)}
              >
                {REQUEST_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
              <Textarea
                rows={2}
                placeholder="请求说明及替代核验联系方式说明"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                className="min-h-[60px] sm:col-span-2"
              />
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" loading={busy}>
                  提交受控隐私请求
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
        <form onSubmit={handleVerifyToken} className="space-y-2.5">
          <h3 className="text-sm font-semibold text-[var(--hp-text-primary)]">确认邮件核验令牌</h3>
          <Input
            type="text"
            size="sm"
            placeholder="粘贴邮件中的一次性核验令牌"
            value={verifyToken}
            onChange={(e) => setVerifyToken(e.target.value)}
            className="font-mono"
          />
          <Button type="submit" variant="outline" size="sm" disabled={busy || verifyToken.trim().length < 16}>
            确认核验
          </Button>
        </form>

        <form onSubmit={handleLookupStatus} className="space-y-2.5">
          <h3 className="text-sm font-semibold text-[var(--hp-text-primary)]">
            凭跟踪凭据查询公开请求状态
          </h3>
          <Input
            type="text"
            size="sm"
            placeholder="请求单号（公开编号）"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            className="font-mono"
          />
          <Input
            type="text"
            size="sm"
            placeholder="一次性跟踪凭据"
            value={lookupReceipt}
            onChange={(e) => setLookupReceipt(e.target.value)}
            className="font-mono"
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={busy || !lookupId.trim() || !lookupReceipt.trim()}
          >
            查询处理进度
          </Button>
          {lookupResult ? (
            <Alert variant="neutral" className="text-[11px]">
              单号 {lookupResult.publicId} · 状态：{formatPrivacyRequestStatus(lookupResult.status)} · 交付方式：
              {formatPrivacyDeliveryChannel(lookupResult.deliveryChannel)}
              {lookupResult.resolutionSummary ? ` · ${lookupResult.resolutionSummary}` : ""}
            </Alert>
          ) : null}
        </form>
      </Card>
    </div>
  );
}
