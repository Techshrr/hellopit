"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PublicTradeDetail, TradeStatus } from "@/modules/discussion";

const KIND_LABELS: Record<string, string> = {
  sell: "出售",
  buy: "求购",
  service: "服务",
  deal: "优惠",
};

const STATUS_LABELS: Record<string, string> = {
  Active: "进行中",
  Completed: "已成交",
  Closed: "已关闭",
  Expired: "已过期",
  Disputed: "争议冻结",
};

export interface TradeTopicCardProps {
  topicPublicId: string;
  trade: PublicTradeDetail;
  isAuthor: boolean;
  canSubmitIntent?: boolean;
  eligibleMerchants?: Array<{
    publicId: string;
    displayName: string;
  }>;
}

export function TradeTopicCard({
  topicPublicId,
  trade,
  isAuthor,
  canSubmitIntent = false,
  eligibleMerchants = [],
}: TradeTopicCardProps) {
  const router = useRouter();
  const [busyStatus, setBusyStatus] = useState<TradeStatus | null>(null);
  const [intentOpen, setIntentOpen] = useState(false);
  const [intentNote, setIntentNote] = useState("");
  const [intentMerchantPublicId, setIntentMerchantPublicId] = useState("");
  const [intentBusy, setIntentBusy] = useState(false);
  const [intentSuccess, setIntentSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleTransition(targetStatus: TradeStatus) {
    if (busyStatus) return;
    setBusyStatus(targetStatus);
    setError(null);

    try {
      const res = await fetch(
        `/api/v1/topics/${encodeURIComponent(topicPublicId)}/trade-status`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetStatus }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "更新交易状态失败");
        return;
      }
      router.refresh();
    } catch {
      setError("网络请求失败");
    } finally {
      setBusyStatus(null);
    }
  }

  async function handleSubmitIntent(e: React.FormEvent) {
    e.preventDefault();
    if (intentBusy) return;
    setIntentBusy(true);
    setError(null);
    setIntentSuccess(null);
    try {
      const res = await fetch(
        `/api/v1/trade-topics/${encodeURIComponent(topicPublicId)}/intents`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requesterMerchantPublicId: intentMerchantPublicId || null,
            note: intentNote.trim() || undefined,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
        intent?: { publicId?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "发起交易意向失败");
        return;
      }
      setIntentSuccess(data.intent?.publicId ?? "CREATED");
      setIntentNote("");
      setIntentOpen(false);
    } catch {
      setError("网络请求失败");
    } finally {
      setIntentBusy(false);
    }
  }

  const priceText = trade.isNegotiable
    ? trade.priceAmount && trade.currency
      ? `${trade.priceAmount} ${trade.currency}（可议价）`
      : "面议"
    : trade.priceAmount && trade.currency
      ? `${trade.priceAmount} ${trade.currency}`
      : "未标注价格";

  return (
    <section className="mx-4 mt-3 space-y-3 rounded border border-amber-200 bg-amber-50/50 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
      {trade.tradeStatus === "Disputed" ? (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 px-3 py-2 font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-200"
        >
          争议冻结警示：该交易当前处于争议调查期（Disputed），回复功能已锁定，作者不可修改交易状态，请等待 Moderator 核查。
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-amber-200/80 px-1.5 py-0.5 font-semibold text-amber-900 dark:bg-amber-900 dark:text-amber-100">
            {KIND_LABELS[trade.tradeKind] ?? trade.tradeKind}
          </span>
          <span className="font-semibold text-neutral-900 dark:text-neutral-100">
            {`价格：${priceText}`}
          </span>
        </div>

        <span
          className={`rounded px-2 py-0.5 font-medium ${
            trade.tradeStatus === "Disputed"
              ? "bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200"
              : trade.tradeStatus === "Active"
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200"
                : "bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
          }`}
        >
          {`状态：${STATUS_LABELS[trade.tradeStatus] ?? trade.tradeStatus}`}
        </span>
      </div>

      {/* 外部联系方式严格由服务端按访问权限裁决后再传给视图 */}
      <div className="rounded border border-neutral-200 bg-white px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900">
        {!trade.contact.hasContact ? (
          <p className="text-neutral-500 dark:text-neutral-400">
            作者未填写外部联系方式，请通过下方公开回复沟通。
          </p>
        ) : trade.contact.contactVisible && trade.contact.contactInfo ? (
          <p className="font-mono text-neutral-900 dark:text-neutral-100">
            {`外部联系方式：${trade.contact.contactInfo}`}
          </p>
        ) : (
          <p className="text-neutral-600 dark:text-neutral-300">
            {trade.contact.requiredVisibility === "tl1"
              ? "外部联系方式仅对 TL1 及以上已激活 Member 可见。"
              : "外部联系方式仅对已验证邮箱的登录 Member 可见。"}
          </p>
        )}
      </div>

      {isAuthor && trade.tradeStatus !== "Disputed" ? (
        <div className="flex flex-wrap items-center gap-2">
          {trade.tradeStatus === "Active" ? (
            <>
              <button
                type="button"
                disabled={busyStatus !== null}
                onClick={() => void handleTransition("Completed")}
                className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                标记为已成交
              </button>
              <button
                type="button"
                disabled={busyStatus !== null}
                onClick={() => void handleTransition("Closed")}
                className="rounded border border-neutral-300 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
              >
                关闭交易
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busyStatus !== null}
              onClick={() => void handleTransition("Active")}
              className="rounded border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
            >
              重新激活（不顶帖）
            </button>
          )}
        </div>
      ) : null}

      {error ? (
        <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>
      ) : null}

      {trade.tradeKind !== "deal" && trade.tradeStatus === "Active" ? (
        <div className="space-y-2 border-t border-amber-200/80 pt-2.5 dark:border-amber-900/40">
          {canSubmitIntent ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIntentOpen((v) => !v)}
                  className="rounded bg-neutral-900 px-3 py-1 text-[11px] font-medium text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-900"
                >
                  {intentOpen ? "收起意向表单" : "发起交易意向"}
                </button>
                <Link
                  href="/trade-intents"
                  className="text-[11px] text-neutral-600 underline hover:text-neutral-900 dark:text-neutral-300"
                >
                  前往交易意向工作台
                </Link>
              </div>
              {intentOpen ? (
                <form onSubmit={(e) => void handleSubmitIntent(e)} className="space-y-2 rounded border border-amber-300 bg-white p-2.5 dark:border-amber-800 dark:bg-neutral-900">
                  {eligibleMerchants.length > 0 ? (
                    <label className="block space-y-1">
                      <span className="text-[11px] text-neutral-600 dark:text-neutral-300">
                        参与主体身份
                      </span>
                      <select
                        value={intentMerchantPublicId}
                        onChange={(e) => setIntentMerchantPublicId(e.target.value)}
                        className="w-full rounded border border-neutral-300 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                      >
                        <option value="">以个人成员身份参与</option>
                        {eligibleMerchants.map((m) => (
                          <option key={m.publicId} value={m.publicId}>
                            {`代表认证商家：${m.displayName}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={intentNote}
                    onChange={(e) => setIntentNote(e.target.value)}
                    placeholder="填写补充说明（如期望对接时间、配置需求等，提交后等待发帖方决定是否建单）"
                    className="w-full rounded border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-950"
                  />
                  <button
                    type="submit"
                    disabled={intentBusy}
                    className="rounded bg-emerald-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {intentBusy ? "提交中..." : "确认提交交易意向"}
                  </button>
                </form>
              ) : null}
              {intentSuccess ? (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  {`交易意向 ${intentSuccess} 已提交，请前往 `}
                  <Link href={`/trade-intents?focus=${encodeURIComponent(intentSuccess)}`} className="underline">
                    交易意向工作台
                  </Link>
                  {" 查看处理进度。"}
                </p>
              ) : null}
            </div>
          ) : isAuthor ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <Link
                href="/trade-intents?scope=received"
                className="font-medium text-amber-900 underline dark:text-amber-200"
              >
                管理收到的交易意向
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      {trade.statusHistory.length > 0 ? (
        <details className="text-[11px] text-neutral-500 dark:text-neutral-400">
          <summary className="cursor-pointer hover:text-neutral-800 dark:hover:text-neutral-200">
            {`查看交易状态变更记录（${trade.statusHistory.length}）`}
          </summary>
          <ul className="mt-1.5 space-y-1 pl-2">
            {trade.statusHistory.map((item, idx) => (
              <li key={`${item.createdAt}-${idx}`}>
                {`${item.createdAt.slice(0, 16).replace("T", " ")} · ${item.actorRole}${
                  item.actorUsername ? `(${item.actorUsername})` : ""
                }：${item.fromStatus ?? "新建"} -> ${item.toStatus}`}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
