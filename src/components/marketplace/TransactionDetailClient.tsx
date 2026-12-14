"use client";

import Link from "next/link";
import { useState } from "react";
import type { TradeTransactionDetailView } from "@/modules/marketplace";

const STATUS_BADGE: Record<string, string> = {
  InProgress: "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200",
  CompletionPending: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  Completed: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  Cancelled: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-200",
  Expired: "bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
};

export interface TransactionDetailClientProps {
  initialTransaction: TradeTransactionDetailView;
  viewerPublicId: string;
}

export function TransactionDetailClient({
  initialTransaction,
  viewerPublicId,
}: TransactionDetailClientProps) {
  const [tx, setTx] = useState<TradeTransactionDetailView>(initialTransaction);
  const [claimNote, setClaimNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [cancelReason, setCancelReason] = useState("");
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
