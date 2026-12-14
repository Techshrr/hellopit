"use client";

import Link from "next/link";
import { useState } from "react";
import type {
  TradeTransactionDetailView,
  TransactionReviewPanelView,
} from "@/modules/marketplace";

const STATUS_BADGE: Record<string, string> = {
  InProgress: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200",
  CompletionPending: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  Completed: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  Cancelled: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-200",
  Expired: "bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
};

export interface TransactionDetailClientProps {
  initialTransaction: TradeTransactionDetailView;
  initialReviews?: TransactionReviewPanelView;
  viewerPublicId: string;
}

export function TransactionDetailClient({
  initialTransaction,
  initialReviews,
  viewerPublicId,
}: TransactionDetailClientProps) {
  const [tx, setTx] = useState<TradeTransactionDetailView>(initialTransaction);
  const [reviewsPanel, setReviewsPanel] = useState<TransactionReviewPanelView | null>(
    initialReviews ?? null
  );
  const [reviewSentiment, setReviewSentiment] = useState<"positive" | "neutral" | "negative">("positive");
  const [reviewComment, setReviewComment] = useState("");
  const [reviewReplyBody, setReviewReplyBody] = useState("");
  const [claimNote, setClaimNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [contactChannel, setContactChannel] = useState<"email" | "telegram" | "whatsapp" | "phone" | "other">("telegram");
  const [contactValue, setContactValue] = useState("");
  const [contactNote, setContactNote] = useState("");
  const [progressBody, setProgressBody] = useState("");
  const [reportCategory, setReportCategory] = useState<string>("fraud");
  const [reportReason, setReportReason] = useState("");
  const [reportCreatedId, setReportCreatedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pendingClaim = tx.activePendingClaim;
  const viewerParty = tx.viewerRole === "buyer" ? tx.buyer : tx.seller;
  const isViewerClaimantParty = Boolean(
    pendingClaim &&
      pendingClaim.claimantParty.partyType === viewerParty.partyType &&
      pendingClaim.claimantParty.partyId === viewerParty.partyId
  );
  const isViewerSameActor = Boolean(
    pendingClaim && pendingClaim.claimantActorPublicId === viewerPublicId
  );

  async function postAction(url: string, body: Record<string, unknown>, okText: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
        transaction?: TradeTransactionDetailView;
      };
      if (!res.ok || !data.transaction) {
        setError(data.error?.message ?? "操作失败");
        return;
      }
      setTx(data.transaction);
      setMessage(okText);
      setClaimNote("");
      setRejectReason("");
      setCancelReason("");
      setContactValue("");
      setContactNote("");
      setProgressBody("");
      if (data.transaction.status === "Completed") {
        const revRes = await fetch(
          `/api/v1/transactions/${encodeURIComponent(data.transaction.publicId)}/reviews`,
          { cache: "no-store" }
        );
        const revData = (await revRes.json().catch(() => ({}))) as {
          ok?: boolean;
          reviews?: TransactionReviewPanelView;
        };
        if (revRes.ok && revData.reviews) {
          setReviewsPanel(revData.reviews);
        }
      }
    } catch {
      setError("网络请求失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded border border-amber-200 bg-amber-50/70 px-3 py-2 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        {tx.disclaimerText}
      </div>

      <div className="rounded border border-neutral-200 bg-white p-4 space-y-3 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-neutral-500">交易 #{tx.publicId}</span>
              <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] dark:bg-neutral-800">
                {tx.tradeKind}
              </span>
              <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] dark:bg-neutral-800">
                我的身份：{tx.viewerRole === "buyer" ? "买方" : "卖方"}
              </span>
            </div>
            <Link
              href={`/t/${encodeURIComponent(tx.topicPublicId)}`}
              className="block text-sm font-semibold text-neutral-900 hover:underline dark:text-neutral-100"
            >
              {tx.topicTitle}
            </Link>
          </div>
          <span
            className={`rounded px-2.5 py-1 font-semibold ${
              STATUS_BADGE[tx.status] ?? "bg-neutral-100 text-neutral-700"
            }`}
          >
            {tx.status}
          </span>
        </div>

        <div className="grid gap-2 border-t border-neutral-100 pt-3 text-neutral-600 dark:border-neutral-800 dark:text-neutral-300 sm:grid-cols-2">
          <div>{`买方主体：${tx.buyer.displayName}（${tx.buyer.partyType}）`}</div>
          <div>{`卖方主体：${tx.seller.displayName}（${tx.seller.partyType}）`}</div>
          <div>
            {`参考价格快照：${
              tx.priceAmountSnapshot && tx.currencySnapshot
                ? `${tx.priceAmountSnapshot} ${tx.currencySnapshot}`
                : "未固定金额"
            }${tx.isNegotiableSnapshot ? "（可议价）" : ""}`}
          </div>
          <div>{`最近有效活动：${tx.lastMeaningfulActivityAt.slice(0, 16).replace("T", " ")} UTC`}</div>
        </div>

        {tx.merchantSuspensionNotice ? (
          <div
            role="alert"
            className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
          >
            {tx.merchantSuspensionNotice.message}
          </div>
        ) : null}

        {tx.status === "Cancelled" && tx.cancelledByRoleLabel ? (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
            <p className="font-semibold">{tx.cancelledByRoleLabel}</p>
            <p className="mt-0.5">{`终止原因：${tx.cancelReason}`}</p>
            <p className="mt-0.5 text-[11px]">
              声明：单方终止仅结束 HelloPit 轻量交易记录，不代表线下合同解除或平台裁定。
            </p>
          </div>
        ) : null}
      </div>

      {message ? (
        <p className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          {message}
        </p>
      ) : null}

      {error ? (
        <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      ) : null}

      {tx.status === "InProgress" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
              发起完成确认声明
            </h2>
            <p className="text-neutral-500 dark:text-neutral-400">
              声明后需另一方在有效期内显式确认才可进入 Completed；超时自动退回 InProgress，绝不推定成交。
            </p>
            <textarea
              rows={2}
              maxLength={500}
              value={claimNote}
              onChange={(e) => setClaimNote(e.target.value)}
              placeholder="完成说明备注（可选）"
              className="w-full rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void postAction(
                  `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/completion-claims`,
                  { note: claimNote.trim() || undefined },
                  "已提交完成确认声明，等待对手方确认。"
                )
              }
              className="rounded bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              声明交易已完成
            </button>
          </div>

          <div className="space-y-2 rounded border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
              单方终止记录（仅 InProgress 可操作）
            </h2>
            <p className="text-neutral-500 dark:text-neutral-400">
              进入不可逆 Cancelled 终态；仅表示单方面结束平台交易记录。
            </p>
            <input
              type="text"
              maxLength={500}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="请填写终止原因（必填，至少 2 个字符）"
              className="w-full rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <button
              type="button"
              disabled={busy || cancelReason.trim().length < 2}
              onClick={() =>
                void postAction(
                  `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/cancel`,
                  { reason: cancelReason.trim() },
                  "已单方面终止该笔交易记录。"
                )
              }
              className="rounded border border-red-300 bg-red-50 px-3 py-1.5 font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
            >
              单方终止此交易记录
            </button>
          </div>
        </div>
      ) : null}

      {tx.status === "CompletionPending" && pendingClaim ? (
        <div className="space-y-3 rounded border border-amber-300 bg-amber-50/50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-amber-950 dark:text-amber-100">
              {`待确认完成声明（#${pendingClaim.publicId}）`}
            </h2>
            <span className="text-[11px] text-amber-800 dark:text-amber-300">
              {`截止时间：${pendingClaim.expiresAt.slice(0, 16).replace("T", " ")} UTC`}
            </span>
          </div>
          <p>{`发起主体：${pendingClaim.claimantParty.displayName}${pendingClaim.note ? ` · 说明：${pendingClaim.note}` : ""}`}</p>

          {isViewerClaimantParty ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void postAction(
                  `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/completion-claims/${encodeURIComponent(pendingClaim.publicId)}/withdraw`,
                  {},
                  "已撤回完成声明，交易返回 InProgress。"
                )
              }
              className="rounded border border-neutral-400 bg-white px-3 py-1.5 font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 dark:bg-neutral-900 dark:text-neutral-200"
            >
              撤回我的完成声明
            </button>
          ) : (
            <div className="space-y-2">
              {isViewerSameActor ? (
                <p className="text-red-600 dark:text-red-400">
                  安全拦截：同一操作人账号禁止同时发起并确认完成。
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy || isViewerSameActor}
                  onClick={() =>
                    void postAction(
                      `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/completion-claims/${encodeURIComponent(pendingClaim.publicId)}/confirm`,
                      {},
                      "已确认交易完成（Completed）。"
                    )
                  }
                  className="rounded bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  确认交易已完成
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={500}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="退回继续交易原因（必填）"
                  className="flex-1 rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
                />
                <button
                  type="button"
                  disabled={busy || rejectReason.trim().length < 2}
                  onClick={() =>
                    void postAction(
                      `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/completion-claims/${encodeURIComponent(pendingClaim.publicId)}/reject`,
                      { reason: rejectReason.trim() },
                      "已退回继续交易（InProgress）。"
                    )
                  }
                  className="rounded border border-red-300 bg-red-50 px-3 py-1 font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                >
                  退回继续交易
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      <div className="rounded border border-neutral-200 bg-white p-4 space-y-3 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
            {`受控联系方式交换（${tx.contactDisclosures.length}）`}
          </h2>
          {tx.contactsHiddenByTerminalStatus ? (
            <span className="rounded bg-neutral-200 px-2 py-0.5 text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              终态已默认隐藏联系方式明文
            </span>
          ) : null}
        </div>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          按单笔交易授权交换，绝不进入公开搜索或邮件正文；撤回后或交易进入 Completed / Cancelled / Expired 终态后自动停止展示明文。
        </p>

        {tx.status === "InProgress" ? (
          <div className="grid gap-2 sm:grid-cols-3">
            <select
              value={contactChannel}
              onChange={(e) =>
                setContactChannel(
                  e.target.value as "email" | "telegram" | "whatsapp" | "phone" | "other"
                )
              }
              className="rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
            >
              <option value="telegram">Telegram</option>
              <option value="email">Email 邮箱</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="phone">电话</option>
              <option value="other">其他约定渠道</option>
            </select>
            <input
              type="text"
              maxLength={300}
              value={contactValue}
              onChange={(e) => setContactValue(e.target.value)}
              placeholder="联系方式内容（如 @handle）"
              className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={300}
                value={contactNote}
                onChange={(e) => setContactNote(e.target.value)}
                placeholder="备注（可选）"
                className="flex-1 rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
              />
              <button
                type="button"
                disabled={busy || contactValue.trim().length < 2}
                onClick={() =>
                  void postAction(
                    `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/contacts`,
                    {
                      channelType: contactChannel,
                      contactValue: contactValue.trim(),
                      note: contactNote.trim() || undefined,
                    },
                    "已授权披露本笔交易联系方式。"
                  )
                }
                className="rounded bg-neutral-900 px-2.5 py-1 font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
              >
                授权披露
              </button>
            </div>
          </div>
        ) : null}

        {tx.contactDisclosures.length === 0 ? (
          <p className="text-neutral-500">暂无单笔联系方式披露记录。</p>
        ) : (
          <ul className="space-y-2">
            {tx.contactDisclosures.map((c) => {
              const isOwn =
                c.discloserParty.partyType === viewerParty.partyType &&
                c.discloserParty.partyId === viewerParty.partyId;
              return (
                <li
                  key={c.publicId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 p-2.5 dark:border-neutral-800"
                >
                  <div>
                    <span className="font-medium">{c.discloserParty.displayName}</span> ·{" "}
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] dark:bg-neutral-800">
                      {c.channelTypeLabel}
                    </span>{" "}
                    {c.revoked ? (
                      <span className="text-neutral-500">（已撤回授权，明文已停止展示）</span>
                    ) : c.hiddenByTerminalStatus || c.contactValue === null ? (
                      <span className="text-neutral-500">（交易已进入终态，明文已自动隐藏）</span>
                    ) : (
                      <span className="font-mono text-neutral-900 dark:text-neutral-100">
                        {c.contactValue}
                      </span>
                    )}
                  </div>
                  {isOwn && !c.revoked && !c.hiddenByTerminalStatus ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void postAction(
                          `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/contacts/${encodeURIComponent(c.publicId)}/revoke`,
                          {},
                          "已撤回该条联系方式后续访问授权。"
                        )
                      }
                      className="rounded border border-neutral-300 px-2 py-0.5 text-[11px] text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
                    >
                      撤回授权
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="rounded border border-neutral-200 bg-white p-4 space-y-3 dark:border-neutral-800 dark:bg-neutral-900">
        <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
          {`追加式交易进度备注（${tx.progressUpdates.length}）`}
        </h2>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          参与方自主填写的自述记录（不代表平台核验），限频防刷并不可删改，绝不自动改变交易主状态或顶帖。
        </p>

        {tx.status === "InProgress" || tx.status === "CompletionPending" ? (
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              maxLength={1000}
              value={progressBody}
              onChange={(e) => setProgressBody(e.target.value)}
              placeholder="补充当前交付、沟通或对接进度（2–1000 字）"
              className="flex-1 rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <button
              type="button"
              disabled={busy || progressBody.trim().length < 2}
              onClick={() =>
                void postAction(
                  `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/progress`,
                  { body: progressBody.trim() },
                  "已追加交易进度备注。"
                )
              }
              className="rounded bg-neutral-900 px-3 py-1 font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
            >
              追加进度
            </button>
          </div>
        ) : null}

        {tx.progressUpdates.length === 0 ? (
          <p className="text-neutral-500">暂无进度备注记录。</p>
        ) : (
          <ul className="space-y-2">
            {tx.progressUpdates.map((p) => (
              <li
                key={p.publicId}
                className="rounded border border-neutral-100 p-2.5 dark:border-neutral-800"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                  <span>{`${p.authorParty.displayName}${p.authorUsername ? ` (${p.authorUsername})` : ""}`}</span>
                  <span>{`${p.createdAt.slice(0, 16).replace("T", " ")} UTC`}</span>
                </div>
                <p className="mt-1 text-neutral-900 dark:text-neutral-100">{p.body}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded border border-neutral-200 bg-white p-4 space-y-2 dark:border-neutral-800 dark:bg-neutral-900">
        <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
          {`完成确认声明历史（${tx.claims.length}）`}
        </h2>
        {tx.claims.length === 0 ? (
          <p className="text-neutral-500">暂无完成确认声明记录。</p>
        ) : (
          <ul className="space-y-1.5 text-neutral-600 dark:text-neutral-300">
            {tx.claims.map((c) => (
              <li key={c.publicId} className="border-b border-neutral-100 pb-1 last:border-none dark:border-neutral-800">
                <span className="font-mono">#{c.publicId}</span> · {c.status} · {c.claimantParty.displayName}
                {c.responseReason ? ` · ${c.responseReason}` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded border border-neutral-200 bg-white p-4 space-y-3 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
            双盲双向交易评价（仅 Completed 交易）
          </h2>
          {reviewsPanel?.reviewDeadline ? (
            <span className="text-[11px] text-neutral-500">
              {`评价/公开截止：${reviewsPanel.reviewDeadline.slice(0, 16).replace("T", " ")} UTC`}
            </span>
          ) : null}
        </div>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          {reviewsPanel?.disclaimerText ??
            "评价与 Merchant Reputation 均源于个人体验，不代表 HelloPit 核验或担保，且与 Trust Level / Credit / Merchant Verification 完全独立。"}
        </p>

        {tx.status !== "Completed" ? (
          <p className="text-neutral-500">
            当前交易尚未进入 Completed 状态，暂不支持提交双盲评价。
          </p>
        ) : (
          <div className="space-y-3">
            {reviewsPanel?.canSubmitReview ? (
              <div className="space-y-2 rounded border border-neutral-100 p-3 dark:border-neutral-800">
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="交易评价倾向"
                    value={reviewSentiment}
                    onChange={(e) =>
                      setReviewSentiment(e.target.value as "positive" | "neutral" | "negative")
                    }
                    className="rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
                  >
                    <option value="positive">好评 (Positive)</option>
                    <option value="neutral">中评 (Neutral)</option>
                    <option value="negative">差评 (Negative)</option>
                  </select>
                  <input
                    type="text"
                    maxLength={1000}
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    placeholder="请客观填写交易体验（2–1000 字；提交后不可更改或删除）"
                    className="flex-1 rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
                  />
                  <button
                    type="button"
                    disabled={busy || reviewComment.trim().length < 2}
                    onClick={async () => {
                      if (busy) return;
                      setBusy(true);
                      setError(null);
                      setMessage(null);
                      try {
                        const res = await fetch(
                          `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/reviews`,
                          {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              sentiment: reviewSentiment,
                              comment: reviewComment.trim(),
                            }),
                          }
                        );
                        const data = (await res.json().catch(() => ({}))) as {
                          error?: { message?: string };
                          reviews?: TransactionReviewPanelView;
                        };
                        if (!res.ok || !data.reviews) {
                          setError(data.error?.message ?? "提交交易评价失败");
                          return;
                        }
                        setReviewsPanel(data.reviews);
                        setReviewComment("");
                        setMessage(
                          data.reviews.counterpartyReview
                            ? "双方均已提交，评价已同步公开。"
                            : "评价已提交进入双盲等待期（对方完成评价或过窗后自动公开）。"
                        );
                      } catch {
                        setError("网络请求失败");
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded bg-neutral-900 px-3 py-1 font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
                  >
                    提交评价
                  </button>
                </div>
              </div>
            ) : null}

            {reviewsPanel?.myReview ? (
              <div className="rounded border border-neutral-100 p-2.5 dark:border-neutral-800">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                  <span>
                    我的评价：{reviewsPanel.myReview.sentiment}（{reviewsPanel.myReview.visibilityStatus}）
                  </span>
                  <span>权重：{reviewsPanel.myReview.weightFactor}</span>
                </div>
                <p className="mt-1 break-all sm:break-words text-neutral-900 dark:text-neutral-100">
                  {reviewsPanel.myReview.comment}
                </p>
                {reviewsPanel.myReview.replyBody ? (
                  <p className="mt-1.5 rounded bg-neutral-50 px-2 py-1 text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                    {`对方公开回复：${reviewsPanel.myReview.replyBody}`}
                  </p>
                ) : null}
              </div>
            ) : null}

            {reviewsPanel?.counterpartyReview ? (
              <div className="space-y-2 rounded border border-neutral-100 p-2.5 dark:border-neutral-800">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                  <span>
                    对方评价（{reviewsPanel.counterpartyReview.reviewerParty.displayName}）：
                    {reviewsPanel.counterpartyReview.sentiment}
                  </span>
                  <span>权重：{reviewsPanel.counterpartyReview.weightFactor}</span>
                </div>
                <p className="break-all sm:break-words text-neutral-900 dark:text-neutral-100">
                  {reviewsPanel.counterpartyReview.comment}
                </p>
                {reviewsPanel.counterpartyReview.replyBody ? (
                  <p className="rounded bg-neutral-50 px-2 py-1 text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                    {`我的公开回复：${reviewsPanel.counterpartyReview.replyBody}`}
                  </p>
                ) : reviewsPanel.counterpartyReview.canReply ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <input
                      type="text"
                      maxLength={500}
                      value={reviewReplyBody}
                      onChange={(e) => setReviewReplyBody(e.target.value)}
                      placeholder="追加 1 次公开回复（2–500 字，不可改删）"
                      className="flex-1 rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
                    />
                    <button
                      type="button"
                      disabled={busy || reviewReplyBody.trim().length < 2}
                      onClick={async () => {
                        const targetRev = reviewsPanel.counterpartyReview;
                        if (busy || !targetRev) return;
                        setBusy(true);
                        setError(null);
                        setMessage(null);
                        try {
                          const res = await fetch(
                            `/api/v1/trade-reviews/${encodeURIComponent(targetRev.publicId)}/reply`,
                            {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ replyBody: reviewReplyBody.trim() }),
                            }
                          );
                          const data = (await res.json().catch(() => ({}))) as {
                            error?: { message?: string };
                            review?: TransactionReviewPanelView["counterpartyReview"];
                          };
                          if (!res.ok || !data.review) {
                            setError(data.error?.message ?? "发表评价回复失败");
                            return;
                          }
                          setReviewsPanel((prev) =>
                            prev ? { ...prev, counterpartyReview: data.review ?? prev.counterpartyReview } : prev
                          );
                          setReviewReplyBody("");
                          setMessage("已发布评价公开回复。");
                        } catch {
                          setError("网络请求失败");
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="rounded border border-neutral-300 px-3 py-1 font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200"
                    >
                      追加 1 次回复
                    </button>
                  </div>
                ) : null}
              </div>
            ) : reviewsPanel?.counterpartyBlindPending ? (
              <p className="text-[11px] text-neutral-500">
                对方已提交评价（当前处于双盲盲态，在您完成评价或评价窗口届满后同步公开）。
              </p>
            ) : null}
          </div>
        )}
      </div>

      <div className="rounded border border-neutral-200 bg-white p-4 space-y-3 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
            交易异常举报（仅限社区治理）
          </h2>
          <Link
            href="/moderation/my-reports"
            className="text-[11px] text-sky-600 hover:underline dark:text-sky-400"
          >
            查看我的举报进度 →
          </Link>
        </div>
        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
          无论交易处于进行中、已完成、已取消或已过期，参与方均可举报涉嫌欺诈、虚假信息或冒充行为。社区治理审核不会修改本笔交易状态、不会重开 Completed，也不构成现实合同或资金仲裁。
        </p>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="举报异常类型"
            value={reportCategory}
            onChange={(e) => setReportCategory(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          >
            <option value="fraud">涉嫌欺诈或骗取财物</option>
            <option value="false_info">虚假交易信息或误导承诺</option>
            <option value="merchant_impersonation">冒充商家或伪造主体资质</option>
            <option value="harassment">恶意骚扰、威胁或不当言行</option>
            <option value="identity_spoofing">身份冒用或异常多号刷单</option>
            <option value="prohibited_item_or_service">发布违规违禁商品或服务</option>
            <option value="other_severe_violation">其他严重违反社区规则行为</option>
          </select>
          <input
            type="text"
            maxLength={500}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="请描述异常事实（5–500 字，勿包含外部密码或隐私证件原文）"
            className="flex-1 rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="button"
            disabled={busy || reportReason.trim().length < 5}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              setError(null);
              setMessage(null);
              try {
                const res = await fetch(
                  `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/reports`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      category: reportCategory,
                      reason: reportReason.trim(),
                    }),
                  }
                );
                const data = (await res.json().catch(() => ({}))) as {
                  error?: { message?: string };
                  report?: { publicId: string };
                };
                if (!res.ok || !data.report) {
                  setError(data.error?.message ?? "提交交易举报失败");
                  return;
                }
                setReportCreatedId(data.report.publicId);
                setReportReason("");
                setMessage(`交易异常举报已受理（编号 ${data.report.publicId}），请勿泄露审核内参。`);
              } catch {
                setError("网络请求失败");
              } finally {
                setBusy(false);
              }
            }}
            className="rounded border border-red-300 px-3 py-1 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/30"
          >
            提交举报
          </button>
        </div>
        {reportCreatedId ? (
          <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
            最新受理编号：<span className="font-mono">{reportCreatedId}</span>，可在{" "}
            <Link href="/moderation/my-reports" className="underline">
              我的举报记录
            </Link>{" "}
            追踪公开进度。
          </p>
        ) : null}
      </div>

      <div className="rounded border border-neutral-200 bg-white p-4 space-y-2 dark:border-neutral-800 dark:bg-neutral-900">
        <h2 className="font-semibold text-neutral-900 dark:text-neutral-100">
          {`不可篡改交易事件时间线（${tx.events.length}）`}
        </h2>
        <ul className="space-y-1 text-neutral-600 dark:text-neutral-300">
          {tx.events.map((ev) => (
            <li key={ev.id}>
              {`${ev.createdAt.slice(0, 16).replace("T", " ")} UTC · ${ev.eventType} (${ev.fromStatus ?? "新建"} -> ${ev.toStatus}) · ${ev.reason}`}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
