"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { PublishedLegalDocumentView } from "@/modules/legal";
import type { TradeReviewPublicView } from "@/modules/marketplace";
import type { PublicModerationLogItem, PublicReportItem } from "@/modules/moderation";

export interface AdminV2GovernancePanelsProps {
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
  const [govTxId, setGovTxId] = useState("");
  const [govAction, setGovAction] = useState<
    "freeze_topic_dispute" | "suspend_merchant" | "mute_party_account"
  >("freeze_topic_dispute");
  const [govTargetAccId, setGovTargetAccId] = useState("");
  const [govReason, setGovReason] = useState("");

  const [reviews, setReviews] = useState(initialReviews);
  const [hideReviewId, setHideReviewId] = useState("");
  const [hideReviewReason, setHideReviewReason] = useState("");

  // 审计日志检索
  const [logs, setLogs] = useState(initialLogs);
  const [logTargetFilter, setLogTargetFilter] = useState("");

  async function refreshLogs(targetType = logTargetFilter) {
    const qs = targetType ? `?targetType=${encodeURIComponent(targetType)}` : "";
    const res = await fetch(`/api/v1/moderation/logs${qs}`);
    if (res.ok) {
      const data = (await res.json()) as { items: PublicModerationLogItem[] };
      setLogs(data.items);
    }
  }

  return (
    <div className="space-y-6">
      {/* 顶部高敏身份重验证门禁状态栏 */}
      <section
        id="admin-reauth"
        className="space-y-2 rounded border border-amber-200 bg-amber-50/50 p-4 dark:border-amber-900/50 dark:bg-amber-950/20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              高敏管理员操作重验证（Re-authentication Gate）
            </h2>
            <p className="mt-0.5 text-[11px] text-neutral-600 dark:text-neutral-400">
              移出邮箱白名单域名、强行切换商家经营状态及失联 Owner 紧急恢复需先完成近期密码重验证（403 REAUTH_REQUIRED 保护）。
            </p>
          </div>
          <span
            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
              reauthed
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"
                : "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
            }`}
          >
            {reauthed ? "高敏授权已激活" : "待验证当前密码"}
          </span>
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
              setNotice("已完成高敏操作身份重验证（有效期内可执行超高敏管理操作）。");
            } finally {
              setBusy(false);
            }
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="password"
            required
            placeholder="输入当前 Admin 登录密码以解锁超高敏操作"
            value={reauthPassword}
            onChange={(e) => setReauthPassword(e.target.value)}
            className="flex-1 rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          >
            完成密码重验证
          </button>
        </form>
      </section>

      {/* 商家经营状态切换 & 失联 Owner 恢复 */}
      <section
        id="admin-merchant-governance"
        className="space-y-4 rounded border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div>
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            商家经营状态切换与失联 Owner 恢复（需密码重验证 + 强制理由）
          </h2>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            切换至 Suspended 会实时冻结新业务并向未完结交易对手方发送警示（绝不篡改历史或已成交记录）；失联 Owner 恢复可重新指定唯一有效 Owner。
          </p>
        </div>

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
              setNotice(`已变更商家 ${target} 经营状态为 ${nextMerchantStatus}`);
              setStatusReason("");
              await refreshLogs();
              router.refresh();
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-2 sm:grid-cols-4"
        >
          <input
            type="text"
            required
            placeholder="商家 Public ID / Slug"
            value={statusMerchantId}
            onChange={(e) => setStatusMerchantId(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <select
            value={nextMerchantStatus}
            onChange={(e) =>
              setNextMerchantStatus(
                e.target.value as "verified" | "suspended" | "expired" | "withdrawn"
              )
            }
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          >
            <option value="suspended">suspended（违规暂停）</option>
            <option value="verified">verified（恢复核验）</option>
            <option value="expired">expired（标记过期）</option>
            <option value="withdrawn">withdrawn（强制退出）</option>
          </select>
          <input
            type="text"
            required
            placeholder="强制操作审计理由（至少 3 字）"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          >
            切换商家状态
          </button>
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
                setError(data.error?.message ?? "执行失联 Owner 恢复失败");
                return;
              }
              setNotice(`已完成商家 ${recMerchantId.trim()} 的失联 Owner 恢复`);
              setRecReason("");
              await refreshLogs();
              router.refresh();
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-2 border-t border-neutral-100 pt-3 sm:grid-cols-4 dark:border-neutral-800"
        >
          <input
            type="text"
            required
            placeholder="企业商家 Public ID"
            value={recMerchantId}
            onChange={(e) => setRecMerchantId(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            required
            placeholder="新任 Owner 账号 Public ID"
            value={recNewOwnerId}
            onChange={(e) => setRecNewOwnerId(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            placeholder="撤权的原失联 Owner ID（可选）"
            value={recLostOwnerId}
            onChange={(e) => setRecLostOwnerId(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            required
            placeholder="线下工单核验及恢复理由（必填）"
            value={recReason}
            onChange={(e) => setRecReason(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded border border-neutral-300 px-3 py-1 font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 sm:w-fit dark:border-neutral-700 dark:text-neutral-200"
          >
            执行失联 Owner 恢复
          </button>
        </form>
      </section>

      {/* 法律政策版本发布与目录 */}
      <section
        id="admin-legal-documents"
        className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div>
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            不可变法律政策版本发布（Legal Document Versions）
          </h2>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            每次发布均计算 SHA-256 摘要并固化不可变版本；勾选「重大修订」将触发已登录/敏感操作 409 重签门禁及 #50/#51 邮件通知。
          </p>
        </div>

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
              setNotice(`已发布法律政策新版本 ${docSlug.trim()} v${docVersion.trim()}`);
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
          <input
            type="text"
            required
            placeholder="文档 Slug（如 terms-of-service）"
            value={docSlug}
            onChange={(e) => setDocSlug(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            required
            placeholder="版本号（如 2026.2）"
            value={docVersion}
            onChange={(e) => setDocVersion(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <select
            value={docLocale}
            onChange={(e) => setDocLocale(e.target.value as "zh-CN" | "en")}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          >
            <option value="zh-CN">zh-CN（简体中文基准）</option>
            <option value="en">en（英文译文）</option>
          </select>
          <input
            type="text"
            required
            placeholder="文档标题"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            required
            placeholder="修订摘要（将随公告/邮件发送）"
            value={docSummary}
            onChange={(e) => setDocSummary(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 sm:col-span-2 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <textarea
            required
            rows={3}
            placeholder="完整 Markdown 正文"
            value={docMarkdown}
            onChange={(e) => setDocMarkdown(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 sm:col-span-3 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={docMajor}
              onChange={(e) => setDocMajor(e.target.checked)}
            />
            重大修订（强制用户重新同意）
          </label>
          <input
            type="text"
            required
            placeholder="发布审批理由（必填）"
            value={docReason}
            onChange={(e) => setDocReason(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          >
            发布法律版本
          </button>
        </form>

        <div className="space-y-1">
          {legalDocs.map((d) => (
            <div
              key={`${d.slug}-${d.activeVersion?.version ?? "draft"}-${d.activeVersion?.effectiveLocale ?? "zh-CN"}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-2.5 py-1 text-[11px] dark:border-neutral-800"
            >
              <span>
                <span className="font-mono font-semibold">{d.slug}</span> ·{" "}
                {d.activeVersion
                  ? `${d.activeVersion.title} · v${d.activeVersion.version} (${d.activeVersion.effectiveLocale})`
                  : `${d.defaultTitleZhCn} · 尚无正式版本`}
              </span>
              {d.activeVersion ? (
                <span className="font-mono text-[10px] text-neutral-400">
                  sha256:{d.activeVersion.contentSha256.slice(0, 12)}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* 交易异常举报处置 & 违规评价治理 */}
      <section
        id="admin-trade-governance"
        className="space-y-4 rounded border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div>
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            交易异常举报联动治理与违规评价隐藏
          </h2>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            处置交易异常举报与隐藏违规评价绝不改变既有交易状态，亦不重开 Completed 交易。
          </p>
        </div>

        {/* 交易异常举报列表 */}
        <div className="space-y-1.5">
          <h3 className="font-medium text-neutral-800 dark:text-neutral-200">
            {`近期举报队列（${reports.length}）`}
          </h3>
          {reports.length === 0 ? (
            <p className="text-[11px] text-neutral-500">暂无待处理或历史举报。</p>
          ) : (
            <div className="space-y-1">
              {reports.slice(0, 20).map((r) => (
                <div
                  key={r.publicId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-2.5 py-1.5 text-[11px] dark:border-neutral-800"
                >
                  <div>
                    <span className="font-mono font-semibold">{`[${r.status}] ${r.targetType}:${r.targetPublicId}`}</span>
                    {r.category ? (
                      <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 text-[10px] text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                        {r.category}
                      </span>
                    ) : null}
                    <span className="ml-2 text-neutral-600 dark:text-neutral-400">{r.reason}</span>
                  </div>
                  {(r.status === "pending" || r.status === "under_review" || r.status === "needs_info") ? (
                    <div className="flex gap-1.5">
                      {r.targetType === "trade_transaction" ? (
                        <button
                          type="button"
                          onClick={() => setGovTxId(r.targetPublicId)}
                          className="rounded border border-sky-300 px-2 py-0.5 text-sky-700"
                        >
                          选中联动处置
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          const note = window.prompt("填写内部审核结论（仅治理可见，必填）：") ?? "";
                          if (!note.trim()) return;
                          const pubSum = window.prompt("填写面向举报人的公开摘要（可选）：") ?? "";
                          clearFeedback();
                          setBusy(true);
                          try {
                            const res = await fetch(
                              `/api/v1/moderation/reports/${encodeURIComponent(r.publicId)}`,
                              {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  resolutionStatus: "resolved",
                                  note: note.trim(),
                                  publicSummary: pubSum.trim() || undefined,
                                }),
                              }
                            );
                            if (res.ok) {
                              setReports((prev) =>
                                prev.map((it) =>
                                  it.publicId === r.publicId ? { ...it, status: "resolved" } : it
                                )
                              );
                              setNotice(`已处置举报 ${r.publicId}`);
                              await refreshLogs();
                            }
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="rounded border border-emerald-300 px-2 py-0.5 text-emerald-700"
                      >
                        采纳结案
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 交易联动治理表单 */}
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
              setNotice(
                `已对交易 ${govTxId.trim()} 关联主体执行 ${govAction}（原交易态维持 ${data.transactionStatusPreserved}）`
              );
              setGovReason("");
              await refreshLogs();
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-2 border-t border-neutral-100 pt-3 sm:grid-cols-4 dark:border-neutral-800"
        >
          <input
            type="text"
            required
            placeholder="关联交易 Public ID"
            value={govTxId}
            onChange={(e) => setGovTxId(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <select
            value={govAction}
            onChange={(e) =>
              setGovAction(
                e.target.value as
                  | "freeze_topic_dispute"
                  | "suspend_merchant"
                  | "mute_party_account"
              )
            }
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          >
            <option value="freeze_topic_dispute">冻结公开主题警示 (Disputed)</option>
            <option value="suspend_merchant">暂停涉事商家 (Suspended)</option>
            <option value="mute_party_account">禁言涉事个人账号</option>
          </select>
          <input
            type="text"
            placeholder="目标账号 ID（仅禁言必填）"
            value={govTargetAccId}
            onChange={(e) => setGovTargetAccId(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            required
            placeholder="社区治理处置理由（至少 3 字）"
            value={govReason}
            onChange={(e) => setGovReason(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded border border-red-300 px-3 py-1 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 sm:w-fit dark:border-red-800 dark:text-red-300"
          >
            执行交易关联治理
          </button>
        </form>

        {/* 违规评价治理隐藏 */}
        <div className="space-y-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
          <h3 className="font-medium text-neutral-800 dark:text-neutral-200">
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
                setNotice(`已隐藏违规评价 #${target} 并触发商家信誉重算`);
                setHideReviewReason("");
                await refreshLogs();
              } finally {
                setBusy(false);
              }
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              required
              placeholder="评价 Public ID"
              value={hideReviewId}
              onChange={(e) => setHideReviewId(e.target.value)}
              className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <input
              type="text"
              required
              placeholder="隐藏违规评价理由（必填）"
              value={hideReviewReason}
              onChange={(e) => setHideReviewReason(e.target.value)}
              className="flex-1 rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded border border-red-300 px-3 py-1 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300"
            >
              隐藏违规评价
            </button>
          </form>

          {reviews.length > 0 ? (
            <div className="space-y-1">
              {reviews.slice(0, 15).map((rev) => (
                <div
                  key={rev.publicId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-2.5 py-1 text-[11px] dark:border-neutral-800"
                >
                  <span>
                    <span className="font-mono font-semibold">#{rev.publicId}</span> · [{rev.visibilityStatus}]{" "}
                    {rev.reviewerParty.displayName} → {rev.revieweeParty.displayName} ({rev.sentiment})：{rev.comment}
                  </span>
                  {rev.visibilityStatus === "published" ? (
                    <button
                      type="button"
                      onClick={() => setHideReviewId(rev.publicId)}
                      className="text-red-600 hover:underline dark:text-red-400"
                    >
                      选中隐藏
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {/* 全站不可篡改 Moderation Log 审计台 */}
      <section
        id="admin-audit-logs"
        className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            全站不可篡改治理审计日志（Moderation Logs）
          </h2>
          <div className="flex items-center gap-2">
            <select
              aria-label="按审计对象类型筛选"
              value={logTargetFilter}
              onChange={(e) => {
                const next = e.target.value;
                setLogTargetFilter(next);
                void refreshLogs(next);
              }}
              className="rounded border border-neutral-300 bg-white px-2 py-1 text-[11px] dark:border-neutral-700 dark:bg-neutral-950"
            >
              <option value="">全部对象类型</option>
              <option value="merchant">merchant</option>
              <option value="merchant_application">merchant_application</option>
              <option value="email_allowlist">email_allowlist</option>
              <option value="legal_document">legal_document</option>
              <option value="jurisdiction">jurisdiction</option>
              <option value="privacy_request">privacy_request</option>
              <option value="trade_transaction">trade_transaction</option>
              <option value="trade_review">trade_review</option>
              <option value="report">report</option>
              <option value="account">account</option>
              <option value="config">config</option>
            </select>
            <button
              type="button"
              onClick={() => void refreshLogs()}
              className="rounded border border-neutral-300 px-2.5 py-1 text-[11px] dark:border-neutral-700"
            >
              刷新日志
            </button>
          </div>
        </div>

        {logs.length === 0 ? (
          <p className="text-[11px] text-neutral-500">当前筛选下暂无审计记录。</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                  <th className="py-1.5 pr-3">时间 (UTC)</th>
                  <th className="py-1.5 pr-3">操作者</th>
                  <th className="py-1.5 pr-3">动作</th>
                  <th className="py-1.5 pr-3">对象</th>
                  <th className="py-1.5">审计理由</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {logs.map((log) => (
                  <tr key={log.publicId}>
                    <td className="py-1 pr-3 font-mono">{log.createdAt.slice(0, 19).replace("T", " ")}</td>
                    <td className="py-1 pr-3">{`${log.actorRole}:${log.actorDisplayName}`}</td>
                    <td className="py-1 pr-3 font-mono">{log.action}</td>
                    <td className="py-1 pr-3 font-mono">{`${log.targetType}:${log.targetPublicId}`}</td>
                    <td className="py-1">{log.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
