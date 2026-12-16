"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuditLogViewer } from "@/components/business";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FormError,
  FormField,
  Input,
  List,
  ListItem,
  NativeSelect,
  Textarea,
  toast,
} from "@/components/ui";
import type { PublishedLegalDocumentView } from "@/modules/legal";
import type { TradeReviewPublicView } from "@/modules/marketplace";
import type { PublicModerationLogItem, PublicReportItem } from "@/modules/moderation";
import {
  formatMerchantOperatingStatus,
  formatModerationTargetType,
  formatReportCategory,
  formatReportStatus,
  formatReviewSentiment,
  formatTransactionStatus,
} from "@/shared/copy/labels";

const GOV_ACTION_LABELS: Record<string, string> = {
  freeze_topic_dispute: "冻结公开帖子并展示风险警示",
  suspend_merchant: "暂停涉事商家资格",
  mute_party_account: "禁言涉事个人账号",
};

const PRESET_LEGAL_DOCUMENTS = [
  { slug: "terms-of-service", title: "服务条款" },
  { slug: "privacy-policy", title: "隐私政策" },
  { slug: "acceptable-use-policy", title: "可接受使用政策" },
  { slug: "merchant-terms", title: "商家服务条款" },
  { slug: "trade-disclaimer", title: "交易免责声明" },
  { slug: "ip-copyright-policy", title: "知识产权与版权政策" },
  { slug: "content-reporting-policy", title: "内容举报与处理政策" },
  { slug: "cookie-policy", title: "Cookie 政策" },
];
import type { AdminSectionKey } from "./admin-sections";

export interface AdminV2GovernancePanelsProps {
  activeSection?: AdminSectionKey;
  initialReauthenticated: boolean;
  initialLegalDocuments: PublishedLegalDocumentView[];
  initialReports: PublicReportItem[];
  initialReviews: TradeReviewPublicView[];
  initialLogs: PublicModerationLogItem[];
  busy: boolean;
  setBusy: (v: boolean) => void;
  setNotice: (msg: string | null) => void;
  setError: (msg: string | null) => void;
  clearFeedback: () => void;
}

export function AdminV2GovernancePanels({
  activeSection = "overview",
  initialReauthenticated,
  initialLegalDocuments,
  initialReports,
  initialReviews,
  initialLogs,
  busy,
  setBusy,
  setNotice,
  setError,
  clearFeedback,
}: AdminV2GovernancePanelsProps) {
  const router = useRouter();
  const [reauthed, setReauthed] = useState(initialReauthenticated);
  const [reauthPassword, setReauthPassword] = useState("");

  // 商家经营状态切换 & 失联 Owner 恢复
  const [statusMerchantId, setStatusMerchantId] = useState("");
  const [nextMerchantStatus, setNextMerchantStatus] = useState<
    "verified" | "suspended" | "expired" | "withdrawn"
  >("suspended");
  const [statusReason, setStatusReason] = useState("");

  const [recMerchantId, setRecMerchantId] = useState("");
  const [recNewOwnerId, setRecNewOwnerId] = useState("");
  const [recLostOwnerId, setRecLostOwnerId] = useState("");
  const [recReason, setRecReason] = useState("");

  // 法律文档版本发布
  const [legalDocs, setLegalDocs] = useState(initialLegalDocuments);
  const [docSlug, setDocSlug] = useState("terms-of-service");
  const [docVersion, setDocVersion] = useState("");
  const [docLocale, setDocLocale] = useState<"zh-CN" | "en">("zh-CN");
  const [docTitle, setDocTitle] = useState("");
  const [docSummary, setDocSummary] = useState("");
  const [docMarkdown, setDocMarkdown] = useState("");
  const [docMajor, setDocMajor] = useState(false);
  const [docReason, setDocReason] = useState("");

  // 交易举报与违规评价治理
  const [reports, setReports] = useState(initialReports);
  const [resolveModal, setResolveModal] = useState<{
    reportPublicId: string;
    note: string;
    publicSummary: string;
    error: string | null;
  } | null>(null);

  const [govTxId, setGovTxId] = useState("");
  const [govAction, setGovAction] = useState<
    "freeze_topic_dispute" | "suspend_merchant" | "mute_party_account"
  >("freeze_topic_dispute");
  const [govTargetAccId, setGovTargetAccId] = useState("");
  const [govReason, setGovReason] = useState("");

  const [reviews, setReviews] = useState(initialReviews);
  const [hideReviewId, setHideReviewId] = useState("");
  const [hideReviewReason, setHideReviewReason] = useState("");

  // 审计日志检索与分页
  const [logs, setLogs] = useState(initialLogs);
  const [logTargetFilter, setLogTargetFilter] = useState("");
  const [logKeyword, setLogKeyword] = useState("");
  const [logPage, setLogPage] = useState(1);

  async function refreshLogs(targetType = logTargetFilter) {
    const qs = targetType ? `?targetType=${encodeURIComponent(targetType)}` : "";
    const res = await fetch(`/api/v1/moderation/logs${qs}`);
    if (res.ok) {
      const data = (await res.json()) as { items: PublicModerationLogItem[] };
      setLogs(data.items);
    }
  }

  async function handleResolveReportSubmit(e: FormEvent) {
    e.preventDefault();
    if (!resolveModal || busy) return;
    const note = resolveModal.note.trim();
    if (!note) {
      setResolveModal({ ...resolveModal, error: "内部审核结论为必填项" });
      return;
    }
    const pubSum = resolveModal.publicSummary.trim();
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/moderation/reports/${encodeURIComponent(resolveModal.reportPublicId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resolutionStatus: "resolved",
            note,
            publicSummary: pubSum || undefined,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setResolveModal({ ...resolveModal, error: json.error?.message ?? "结案处理失败" });
        return;
      }
      setReports((prev) =>
        prev.map((it) =>
          it.publicId === resolveModal.reportPublicId ? { ...it, status: "resolved" } : it
        )
      );
      const msg = `已处置举报 ${resolveModal.reportPublicId}`;
      setNotice(msg);
      toast.success(msg);
      setResolveModal(null);
      await refreshLogs();
    } finally {
      setBusy(false);
    }
  }

  const isVisible = (...sections: AdminSectionKey[]) => sections.includes(activeSection);

  return (
    <div className="space-y-5">
      {/* 顶部高敏身份重验证门禁状态栏 */}
      {isVisible("overview", "merchants", "settings", "compliance", "audit") ? (
      <Card
        id="admin-reauth"
        className="border-[var(--hp-warning-border)] bg-[var(--hp-warning-bg)]/45 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">
              高敏管理员操作重验证
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--hp-text-muted)]">
              移除邮箱白名单域名、强行切换商家经营状态及失联所有者紧急恢复前需先完成近期密码重验证。
            </p>
          </div>
          <Badge variant={reauthed ? "success" : "warning"}>
            {reauthed ? "高敏授权已激活" : "待验证当前密码"}
          </Badge>
        </div>

        <form
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            clearFeedback();
            setBusy(true);
            try {
              const res = await fetch("/api/v1/auth/reauthenticate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ currentPassword: reauthPassword }),
              });
              const data = (await res.json().catch(() => ({}))) as {
                reauthenticated?: boolean;
                error?: { message?: string };
              };
              if (!res.ok || !data.reauthenticated) {
                setError(data.error?.message ?? "管理员密码重验证失败");
                return;
              }
              setReauthed(true);
              setReauthPassword("");
              const msg = "已完成高敏操作身份重验证（有效期内可执行超高敏管理操作）。";
              setNotice(msg);
              toast.success("高敏身份重验证已激活");
            } finally {
              setBusy(false);
            }
          }}
          className="flex flex-wrap gap-2"
        >
          <Input
            type="password"
            size="sm"
            required
            placeholder="输入当前管理员登录密码以解锁超高敏操作"
            value={reauthPassword}
            onChange={(e) => setReauthPassword(e.target.value)}
            className="flex-1 min-w-[200px]"
          />
          <Button type="submit" size="sm" loading={busy}>
            完成密码重验证
          </Button>
        </form>
      </Card>
      ) : null}

      {/* 商家经营状态切换 & 失联所有者恢复 */}
      {isVisible("merchants") ? (
      <Card id="admin-merchant-governance">
        <CardHeader>
          <CardTitle>商家经营状态切换与失联所有者恢复（需密码重验证与操作理由）</CardTitle>
          <CardDescription>
            切换至暂停状态将实时冻结新业务并向未完结交易对手方发送风险警示（绝不篡改历史或已成交记录）；失联恢复可重新指定唯一有效所有者。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              clearFeedback();
              setBusy(true);
              try {
                const target = statusMerchantId.trim();
                const res = await fetch(
                  `/api/v1/admin/merchants/${encodeURIComponent(target)}/status`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      nextStatus: nextMerchantStatus,
                      reason: statusReason.trim(),
                    }),
                  }
                );
                const data = (await res.json().catch(() => ({}))) as {
                  ok?: boolean;
                  error?: { message?: string };
                };
                if (!res.ok || !data.ok) {
                  setError(data.error?.message ?? "更新商家经营状态失败");
                  return;
                }
                const msg = `已变更商家 ${target} 经营状态为：${formatMerchantOperatingStatus(nextMerchantStatus)}`;
                setNotice(msg);
                toast.success(msg);
                setStatusReason("");
                await refreshLogs();
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-2 sm:grid-cols-4"
          >
            <Input
              type="text"
              size="sm"
              required
              placeholder="商家编号或主页标识"
              value={statusMerchantId}
              onChange={(e) => setStatusMerchantId(e.target.value)}
            />
            <NativeSelect
              selectSize="sm"
              value={nextMerchantStatus}
              onChange={(e) =>
                setNextMerchantStatus(
                  e.target.value as "verified" | "suspended" | "expired" | "withdrawn"
                )
              }
            >
              <option value="suspended">违规暂停</option>
              <option value="verified">恢复核验</option>
              <option value="expired">标记过期</option>
              <option value="withdrawn">强制退出</option>
            </NativeSelect>
            <Input
              type="text"
              size="sm"
              required
              placeholder="强制操作审计理由（至少 3 字）"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={busy}>
              切换商家状态
            </Button>
          </form>

          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              clearFeedback();
              setBusy(true);
              try {
                const res = await fetch(
                  `/api/v1/admin/merchants/${encodeURIComponent(recMerchantId.trim())}/owner-recovery`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      newOwnerAccountPublicId: recNewOwnerId.trim(),
                      revokeLostOwnerAccountPublicId: recLostOwnerId.trim() || null,
                      reason: recReason.trim(),
                    }),
                  }
                );
                const data = (await res.json().catch(() => ({}))) as {
                  ok?: boolean;
                  error?: { message?: string };
                };
                if (!res.ok || !data.ok) {
                  setError(data.error?.message ?? "执行失联所有者恢复失败");
                  return;
                }
                const msg = `已完成商家 ${recMerchantId.trim()} 的失联所有者恢复`;
                setNotice(msg);
                toast.success(msg);
                setRecReason("");
                await refreshLogs();
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-2 border-t border-[var(--hp-divider)] pt-3 sm:grid-cols-4"
          >
            <Input
              type="text"
              size="sm"
              required
              placeholder="企业商家编号"
              value={recMerchantId}
              onChange={(e) => setRecMerchantId(e.target.value)}
            />
            <Input
              type="text"
              size="sm"
              required
              placeholder="新任所有者会员编号"
              value={recNewOwnerId}
              onChange={(e) => setRecNewOwnerId(e.target.value)}
            />
            <Input
              type="text"
              size="sm"
              placeholder="撤权的原失联所有者编号（可选）"
              value={recLostOwnerId}
              onChange={(e) => setRecLostOwnerId(e.target.value)}
            />
            <Input
              type="text"
              size="sm"
              required
              placeholder="线下工单核验及恢复理由（必填）"
              value={recReason}
              onChange={(e) => setRecReason(e.target.value)}
            />
            <Button type="submit" variant="outline" size="sm" disabled={busy} className="sm:w-fit">
              执行失联所有者恢复
            </Button>
          </form>
        </CardContent>
      </Card>
      ) : null}

      {/* 法律政策版本发布与目录 */}
      {isVisible("compliance") ? (
      <Card id="admin-legal-documents">
        <CardHeader>
          <CardTitle>法律政策版本发布</CardTitle>
          <CardDescription>
            每次发布都会固化文档版本并记录校验摘要；若勾选「重大修订」，系统将要求所有成员重新确认新版本并发送版本更新通知邮件。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              clearFeedback();
              setBusy(true);
              try {
                const res = await fetch("/api/v1/admin/legal/documents", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    slug: docSlug.trim(),
                    version: docVersion.trim(),
                    locale: docLocale,
                    title: docTitle.trim(),
                    summary: docSummary.trim(),
                    bodyMarkdown: docMarkdown.trim(),
                    isMajorRevision: docMajor,
                    reason: docReason.trim(),
                  }),
                });
                const data = (await res.json().catch(() => ({}))) as {
                  version?: { publicId: string; version: string };
                  error?: { message?: string };
                };
                if (!res.ok || !data.version) {
                  setError(data.error?.message ?? "发布法律文档新版本失败");
                  return;
                }
                const listRes = await fetch("/api/v1/admin/legal/documents");
                if (listRes.ok) {
                  const listData = (await listRes.json()) as {
                    documents: PublishedLegalDocumentView[];
                  };
                  setLegalDocs(listData.documents);
                }
                const msg = `已发布法律政策新版本 ${docSlug.trim()} v${docVersion.trim()}`;
                setNotice(msg);
                toast.success(msg);
                setDocVersion("");
                setDocMarkdown("");
                setDocReason("");
                await refreshLogs();
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            <NativeSelect
              selectSize="sm"
              required
              aria-label="选择法律政策文档"
              value={docSlug}
              onChange={(e) => setDocSlug(e.target.value)}
            >
              {PRESET_LEGAL_DOCUMENTS.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.title}
                </option>
              ))}
              {legalDocs
                .filter((d) => !PRESET_LEGAL_DOCUMENTS.some((p) => p.slug === d.slug))
                .map((d) => (
                  <option key={d.slug} value={d.slug}>
                    {d.defaultTitleZhCn}
                  </option>
                ))}
            </NativeSelect>
            <Input
              type="text"
              size="sm"
              required
              placeholder="版本号（如 2026.2）"
              value={docVersion}
              onChange={(e) => setDocVersion(e.target.value)}
            />
            <NativeSelect
              selectSize="sm"
              value={docLocale}
              onChange={(e) => setDocLocale(e.target.value as "zh-CN" | "en")}
            >
              <option value="zh-CN">简体中文基准</option>
              <option value="en">英文译文</option>
            </NativeSelect>
            <Input
              type="text"
              size="sm"
              required
              placeholder="文档标题"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
            />
            <Input
              type="text"
              size="sm"
              required
              placeholder="修订摘要（将随公告/邮件发送）"
              value={docSummary}
              onChange={(e) => setDocSummary(e.target.value)}
              className="sm:col-span-2"
            />
            <Textarea
              required
              rows={3}
              placeholder="完整 Markdown 正文"
              value={docMarkdown}
              onChange={(e) => setDocMarkdown(e.target.value)}
              className="min-h-[76px] sm:col-span-3"
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--hp-text-secondary)]">
              <Checkbox checked={docMajor} onCheckedChange={(v) => setDocMajor(v === true)} />
              <span>重大修订（强制用户重新同意）</span>
            </label>
            <Input
              type="text"
              size="sm"
              required
              placeholder="发布审批理由（必填）"
              value={docReason}
              onChange={(e) => setDocReason(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={busy}>
              发布法律版本
            </Button>
          </form>

          <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
            {legalDocs.map((d) => (
              <ListItem
                key={`${d.slug}-${d.activeVersion?.version ?? "draft"}-${d.activeVersion?.effectiveLocale ?? "zh-CN"}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]"
              >
                <span>
                  <span className="font-medium text-[var(--hp-text-primary)]">
                    {d.activeVersion ? d.activeVersion.title : d.defaultTitleZhCn}
                  </span>{" "}
                  ·{" "}
                  {d.activeVersion
                    ? `版本 ${d.activeVersion.version}（${d.activeVersion.effectiveLocale === "en" ? "英文" : "简体中文"}）`
                    : "尚无正式版本"}
                </span>
                {d.activeVersion ? (
                  <span className="font-mono text-[10px] text-[var(--hp-text-muted)]">
                    sha256:{d.activeVersion.contentSha256.slice(0, 12)}
                  </span>
                ) : null}
              </ListItem>
            ))}
          </List>
        </CardContent>
      </Card>
      ) : null}

      {/* 交易异常举报处置 & 违规评价治理 */}
      {isVisible("trade") ? (
      <Card id="admin-trade-governance">
        <CardHeader>
          <CardTitle>交易异常举报联动治理与违规评价隐藏</CardTitle>
          <CardDescription>
            处置交易异常举报与隐藏违规评价绝不改变既有交易状态，亦不重开已完成交易。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-[var(--hp-text-primary)]">
              {`近期举报队列（${reports.length}）`}
            </h3>
            {reports.length === 0 ? (
              <EmptyState compact title="暂无举报" description="暂无待处理或历史举报。" />
            ) : (
              <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
                {reports.slice(0, 20).map((r) => (
                  <ListItem
                    key={r.publicId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]"
                  >
                    <div className="min-w-0 space-x-1.5">
                      <Badge variant={r.status === "resolved" ? "success" : "warning"}>
                        {formatReportStatus(r.status)}
                      </Badge>
                      <span className="font-mono font-semibold text-[var(--hp-text-primary)]">
                        {formatModerationTargetType(r.targetType)} · {r.targetPublicId}
                      </span>
                      {r.category ? <Badge variant="subtle">{formatReportCategory(r.category)}</Badge> : null}
                      <span className="text-[var(--hp-text-secondary)]">{r.reason}</span>
                    </div>
                    {r.status === "pending" || r.status === "under_review" || r.status === "needs_info" ? (
                      <div className="flex shrink-0 gap-1.5">
                        {r.targetType === "trade_transaction" ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => setGovTxId(r.targetPublicId)}
                          >
                            选中联动处置
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="primary"
                          size="xs"
                          disabled={busy}
                          onClick={() =>
                            setResolveModal({
                              reportPublicId: r.publicId,
                              note: "",
                              publicSummary: "",
                              error: null,
                            })
                          }
                        >
                          采纳结案
                        </Button>
                      </div>
                    ) : null}
                  </ListItem>
                ))}
              </List>
            )}
          </div>

          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              clearFeedback();
              setBusy(true);
              try {
                const res = await fetch(
                  `/api/v1/moderation/transactions/${encodeURIComponent(govTxId.trim())}/governance`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: govAction,
                      targetAccountPublicId: govTargetAccId.trim() || undefined,
                      reason: govReason.trim(),
                    }),
                  }
                );
                const data = (await res.json().catch(() => ({}))) as {
                  ok?: boolean;
                  transactionStatusPreserved?: string;
                  error?: { message?: string };
                };
                if (!res.ok || !data.ok) {
                  setError(data.error?.message ?? "执行交易联动治理失败");
                  return;
                }
                const actionLabel = GOV_ACTION_LABELS[govAction] ?? govAction;
                const statusLabel = formatTransactionStatus(data.transactionStatusPreserved ?? "");
                const msg = `已对交易 ${govTxId.trim()} 关联主体执行「${actionLabel}」（原交易状态维持：${statusLabel}）`;
                setNotice(msg);
                toast.success(msg);
                setGovReason("");
                await refreshLogs();
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-2 border-t border-[var(--hp-divider)] pt-3 sm:grid-cols-4"
          >
            <Input
              type="text"
              size="sm"
              required
              placeholder="关联交易编号"
              value={govTxId}
              onChange={(e) => setGovTxId(e.target.value)}
            />
            <NativeSelect
              selectSize="sm"
              value={govAction}
              onChange={(e) =>
                setGovAction(
                  e.target.value as
                    | "freeze_topic_dispute"
                    | "suspend_merchant"
                    | "mute_party_account"
                )
              }
            >
              <option value="freeze_topic_dispute">冻结公开帖子并展示风险警示</option>
              <option value="suspend_merchant">暂停涉事商家资格</option>
              <option value="mute_party_account">禁言涉事个人账号</option>
            </NativeSelect>
            <Input
              type="text"
              size="sm"
              placeholder="目标账号编号（仅禁言必填）"
              value={govTargetAccId}
              onChange={(e) => setGovTargetAccId(e.target.value)}
            />
            <Input
              type="text"
              size="sm"
              required
              placeholder="社区治理处置理由（至少 3 字）"
              value={govReason}
              onChange={(e) => setGovReason(e.target.value)}
            />
            <Button type="submit" variant="destructive" size="sm" disabled={busy} className="sm:w-fit">
              执行交易关联治理
            </Button>
          </form>

          {/* 违规评价治理隐藏 */}
          <div className="space-y-2.5 border-t border-[var(--hp-divider)] pt-3">
            <h3 className="text-xs font-semibold text-[var(--hp-text-primary)]">
              {`已公开评价治理与违规隐藏（${reviews.length}）`}
            </h3>
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                clearFeedback();
                setBusy(true);
                try {
                  const target = hideReviewId.trim();
                  const res = await fetch(
                    `/api/v1/moderation/reviews/${encodeURIComponent(target)}/hide`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ reason: hideReviewReason.trim() }),
                    }
                  );
                  const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    error?: { message?: string };
                  };
                  if (!res.ok || !data.ok) {
                    setError(data.error?.message ?? "隐藏违规评价失败");
                    return;
                  }
                  const listRes = await fetch("/api/v1/admin/moderation/reviews");
                  if (listRes.ok) {
                    const listData = (await listRes.json()) as {
                      reviews: TradeReviewPublicView[];
                    };
                    setReviews(listData.reviews);
                  }
                  const msg = `已隐藏违规评价 #${target} 并触发商家信誉重算`;
                  setNotice(msg);
                  toast.success(msg);
                  setHideReviewReason("");
                  await refreshLogs();
                } finally {
                  setBusy(false);
                }
              }}
              className="flex flex-wrap gap-2"
            >
              <Input
                type="text"
                size="sm"
                required
                placeholder="评价编号"
                value={hideReviewId}
                onChange={(e) => setHideReviewId(e.target.value)}
                className="w-44"
              />
              <Input
                type="text"
                size="sm"
                required
                placeholder="隐藏违规评价理由（必填）"
                value={hideReviewReason}
                onChange={(e) => setHideReviewReason(e.target.value)}
                className="flex-1 min-w-[200px]"
              />
              <Button type="submit" variant="destructive" size="sm" disabled={busy}>
                隐藏违规评价
              </Button>
            </form>

            {reviews.length > 0 ? (
              <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
                {reviews.slice(0, 15).map((rev) => (
                  <ListItem
                    key={rev.publicId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11px]"
                  >
                    <span>
                      <span className="font-mono font-semibold text-[var(--hp-text-primary)]">
                        #{rev.publicId}
                      </span>{" "}
                      · [{rev.visibilityStatus === "published" ? "已公开" : "已隐藏"}]{" "}
                      {rev.reviewerParty.displayName} → {rev.revieweeParty.displayName}（
                      {formatReviewSentiment(rev.sentiment)}）：{rev.comment}
                    </span>
                    {rev.visibilityStatus === "published" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setHideReviewId(rev.publicId)}
                        className="text-[var(--hp-error-fg)]"
                      >
                        选中隐藏
                      </Button>
                    ) : null}
                  </ListItem>
                ))}
              </List>
            ) : null}
          </div>
        </CardContent>
      </Card>
      ) : null}

      {/* 全站不可篡改治理审计日志 */}
      {isVisible("audit") ? (
      <Card id="admin-audit-logs">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>全站不可篡改治理审计日志</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              size="sm"
              placeholder="按操作人、编号或原因检索..."
              value={logKeyword}
              onChange={(e) => {
                setLogKeyword(e.target.value);
                setLogPage(1);
              }}
              className="w-48"
            />
            <NativeSelect
              selectSize="sm"
              aria-label="按审计对象类型筛选"
              value={logTargetFilter}
              onChange={(e) => {
                const next = e.target.value;
                setLogTargetFilter(next);
                setLogPage(1);
                void refreshLogs(next);
              }}
              className="w-40 text-[11px]"
            >
              <option value="">全部对象类型</option>
              {[
                "topic",
                "reply",
                "merchant",
                "merchant_application",
                "email_allowlist",
                "legal_document",
                "jurisdiction",
                "privacy_request",
                "trade_transaction",
                "trade_review",
                "report",
                "account",
                "config",
              ].map((t) => (
                <option key={t} value={t}>
                  {formatModerationTargetType(t)}
                </option>
              ))}
            </NativeSelect>
            <Button type="button" variant="outline" size="xs" onClick={() => void refreshLogs()}>
              刷新日志
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {(() => {
            const kw = logKeyword.trim().toLowerCase();
            const filteredLogs = kw
              ? logs.filter(
                  (l) =>
                    l.targetPublicId.toLowerCase().includes(kw) ||
                    (l.actorUsername ?? "").toLowerCase().includes(kw) ||
                    (l.reason ?? "").toLowerCase().includes(kw) ||
                    l.action.toLowerCase().includes(kw)
                )
              : logs;
            const perPage = 12;
            const totalLogPages = Math.max(1, Math.ceil(filteredLogs.length / perPage));
            const safePage = Math.min(logPage, totalLogPages);
            const pagedLogs = filteredLogs.slice((safePage - 1) * perPage, safePage * perPage);
            return (
              <>
                <AuditLogViewer logs={pagedLogs} emptyText="当前筛选下暂无审计记录。" />
                {totalLogPages > 1 ? (
                  <div className="flex items-center justify-between text-xs text-[var(--hp-text-muted)]">
                    <span className="tabular-nums">
                      第 {safePage} / {totalLogPages} 页（共 {filteredLogs.length} 条）
                    </span>
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={safePage <= 1}
                        onClick={() => setLogPage(safePage - 1)}
                      >
                        上一页
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={safePage >= totalLogPages}
                        onClick={() => setLogPage(safePage + 1)}
                      >
                        下一页
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            );
          })()}
        </CardContent>
      </Card>
      ) : null}

      <Dialog open={resolveModal !== null} onOpenChange={(next) => !next && setResolveModal(null)}>
        <DialogContent className="max-w-md">
          {resolveModal ? (
            <form onSubmit={(e) => void handleResolveReportSubmit(e)} className="space-y-4">
              <DialogHeader>
                <DialogTitle>采纳并结案举报 #{resolveModal.reportPublicId}</DialogTitle>
                <DialogDescription>
                  内部审核结论仅在治理审计后台留存；面向举报人的公开摘要可选填，留空则采用标准脱敏提示。
                </DialogDescription>
              </DialogHeader>

              <FormField label="内部审核结论（仅治理可见）" required>
                <Textarea
                  rows={3}
                  required
                  value={resolveModal.note}
                  onChange={(e) =>
                    setResolveModal({ ...resolveModal, note: e.target.value, error: null })
                  }
                  placeholder="填写核查结论与操作依据"
                  autoFocus
                />
              </FormField>

              <FormField label="面向举报人的公开摘要（可选）">
                <Textarea
                  rows={2}
                  value={resolveModal.publicSummary}
                  onChange={(e) =>
                    setResolveModal({
                      ...resolveModal,
                      publicSummary: e.target.value,
                      error: null,
                    })
                  }
                  placeholder="可选面向举报人的公开反馈"
                />
              </FormField>

              <FormError>{resolveModal.error}</FormError>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setResolveModal(null)}
                  disabled={busy}
                >
                  取消
                </Button>
                <Button type="submit" loading={busy}>
                  确认结案
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
