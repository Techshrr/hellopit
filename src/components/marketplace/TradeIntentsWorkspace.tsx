"use client";

import Link from "next/link";
import { useState } from "react";
import type { TradeIntentView } from "@/modules/marketplace";
import {
  formatDateTimeCn,
  formatTradeIntentStatus,
  formatTradeKind,
} from "@/shared/copy/labels";

const STATUS_BADGE: Record<string, string> = {
  Pending: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  Accepted: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  Declined: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-200",
  Withdrawn: "bg-[var(--hp-surface-muted)] text-[var(--hp-text-muted)]",
  Expired: "bg-[var(--hp-surface-muted)] text-[var(--hp-text-muted)]",
  ClosedByTopic: "bg-[var(--hp-surface-muted)] text-[var(--hp-text-muted)]",
};

export interface TradeIntentsWorkspaceProps {
  initialItems: TradeIntentView[];
  focusPublicId?: string;
}

export function TradeIntentsWorkspace({
  initialItems,
  focusPublicId,
}: TradeIntentsWorkspaceProps) {
  const [items, setItems] = useState<TradeIntentView[]>(initialItems);
  const [tab, setTab] = useState<"all" | "received" | "sent">("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    intentPublicId: string;
    activeTransactionCount: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const filtered = items.filter((item) => {
    if (tab === "received") return item.viewerPerspective === "received";
    if (tab === "sent") return item.viewerPerspective === "sent";
    return true;
  });

  async function refreshList() {
    const res = await fetch("/api/v1/trade-intents", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { items?: TradeIntentView[] };
      if (data.items) setItems(data.items);
    }
  }

  async function handleAccept(intentPublicId: string, confirmMultiTransaction = false) {
    setBusyId(intentPublicId);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/trade-intents/${encodeURIComponent(intentPublicId)}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmMultiTransaction }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string; details?: { activeTransactionCount?: number } };
        activeTransactionCount?: number;
        transaction?: { publicId?: string };
      };
      if (!res.ok) {
        if (data.error?.code === "MULTI_TRANSACTION_CONFIRM_REQUIRED") {
          const count =
            data.activeTransactionCount ?? data.error.details?.activeTransactionCount ?? 1;
          setConfirmDialog({ intentPublicId, activeTransactionCount: count });
          return;
        }
        setError(data.error?.message ?? "接受交易意向失败");
        return;
      }
      setConfirmDialog(null);
      setMessage(
        `已接受意向并建立交易记录 ${data.transaction?.publicId ?? ""}（当前处于进行中）。`
      );
      await refreshList();
    } catch {
      setError("网络请求失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDecline(intentPublicId: string) {
    setBusyId(intentPublicId);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/trade-intents/${encodeURIComponent(intentPublicId)}/decline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "发帖方拒绝该交易意向" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "拒绝交易意向失败");
        return;
      }
      setMessage("已拒绝该交易意向。");
      await refreshList();
    } catch {
      setError("网络请求失败");
    } finally {
      setBusyId(null);
    }
  }

  async function handleWithdraw(intentPublicId: string) {
    setBusyId(intentPublicId);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/trade-intents/${encodeURIComponent(intentPublicId)}/withdraw`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "发起方主动撤回" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "撤回交易意向失败");
        return;
      }
      setMessage("已撤回该待处理交易意向。");
      await refreshList();
    } catch {
      setError("网络请求失败");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(
          [
            ["all", "全部意向"],
            ["received", "我收到的（待决定）"],
            ["sent", "我发起的"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded border px-3 py-1.5 font-medium ${
              tab === k
                ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
                : "border-neutral-300 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
        平台定位声明：交易意向仅表示双方初步沟通意愿，接受建单后进入轻量交易记录工具；HelloPit 不提供站内支付、资金托管、第三方担保或赔付服务。
      </div>

      {message ? (
        <p className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          {message}
        </p>
      ) : null}

      {error ? (
        <p className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      ) : null}

      {confirmDialog ? (
        <div
          role="dialog"
          aria-modal="true"
          className="space-y-2 rounded border border-amber-400 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <p className="font-semibold">
            {`防误操作二次确认：该交易主题当前已有 ${confirmDialog.activeTransactionCount} 笔进行中的交易记录。`}
          </p>
          <p>
            若属单件商品请勿重复承诺；若属多库存商品或持续服务容量允许，请点击“确认并发起第 {confirmDialog.activeTransactionCount + 1} 笔独立交易”。
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleAccept(confirmDialog.intentPublicId, true)}
              className="rounded bg-amber-700 px-3 py-1 font-medium text-white hover:bg-amber-800"
            >
              确认并发起新交易
            </button>
            <button
              type="button"
              onClick={() => setConfirmDialog(null)}
              className="rounded border border-neutral-400 px-3 py-1"
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <p className="rounded border border-dashed border-neutral-300 p-6 text-center text-xs text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
          暂无匹配的交易意向记录。
        </p>
      ) : (
        <ul className="space-y-3">
          {filtered.map((item) => {
            const isFocused = focusPublicId === item.publicId;
            return (
              <li
                key={item.publicId}
                className={`space-y-2 rounded-md border p-4 text-xs ${
                  isFocused
                    ? "border-[var(--hp-accent)] bg-[var(--hp-accent-soft)]"
                    : "border-[var(--hp-border)] bg-[var(--hp-surface)]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-[var(--hp-text-muted)]">
                      #{item.publicId}
                    </span>
                    <Link
                      href={`/t/${encodeURIComponent(item.topicPublicId)}`}
                      className="font-semibold text-[var(--hp-text)] hover:text-[var(--hp-accent)]"
                    >
                      {item.topicTitle}
                    </Link>
                    <span className="rounded bg-[var(--hp-surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--hp-text-muted)]">
                      {formatTradeKind(item.tradeKind)}
                    </span>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 font-medium ${
                      STATUS_BADGE[item.status] ?? "bg-[var(--hp-surface-muted)] text-[var(--hp-text-muted)]"
                    }`}
                  >
                    {formatTradeIntentStatus(item.status)}
                  </span>
                </div>

                <div className="grid gap-1 text-[var(--hp-text-muted)] sm:grid-cols-2">
                  <div>{`买方主体：${item.buyer.displayName}（${
                    item.buyer.partyType === "merchant" ? "商家主体" : "个人会员"
                  }）`}</div>
                  <div>{`卖方主体：${item.seller.displayName}（${
                    item.seller.partyType === "merchant" ? "商家主体" : "个人会员"
                  }）`}</div>
                  <div>{`发起时间：${formatDateTimeCn(item.createdAt)} UTC`}</div>
                  <div>{`有效截止：${formatDateTimeCn(item.expiresAt)} UTC`}</div>
                </div>

                {item.note ? (
                  <p className="rounded bg-neutral-50 px-2.5 py-1.5 text-neutral-700 dark:bg-neutral-800/70 dark:text-neutral-200">
                    {`留言：${item.note}`}
                  </p>
                ) : null}

                {item.decisionReason && item.status !== "Pending" ? (
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {`处置说明：${item.decisionReason}`}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {item.status === "Pending" && item.viewerPerspective === "received" ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === item.publicId}
                        onClick={() => void handleAccept(item.publicId, false)}
                        className="rounded bg-emerald-700 px-3 py-1 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        接受并建单
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.publicId}
                        onClick={() => void handleDecline(item.publicId)}
                        className="rounded border border-red-300 bg-red-50 px-3 py-1 font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                      >
                        拒绝意向
                      </button>
                    </>
                  ) : null}

                  {item.status === "Pending" && item.viewerPerspective === "sent" ? (
                    <button
                      type="button"
                      disabled={busyId === item.publicId}
                      onClick={() => void handleWithdraw(item.publicId)}
                      className="rounded border border-neutral-300 px-3 py-1 font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300"
                    >
                      撤回意向
                    </button>
                  ) : null}

                  {item.transactionPublicId ? (
                    <Link
                      href={`/transactions/${encodeURIComponent(item.transactionPublicId)}`}
                      className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] text-emerald-800 hover:underline dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                    >
                      {`进入交易工作台：${item.transactionPublicId}`}
                    </Link>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
