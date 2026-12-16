"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
import {
  TradeIntentStatusBadge,
  TradePartyIdentity,
  TradeTypeBadge,
} from "@/components/business";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  EmptyState,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
} from "@/components/ui";
import { cn } from "@/design-system";
import type { TradeIntentView } from "@/modules/marketplace";
import { formatDateTimeCn, formatTradeIntentDecisionReason } from "@/shared/copy/labels";

export interface TradeIntentsWorkspaceProps {
  initialItems: TradeIntentView[];
  focusPublicId?: string;
}

const TRADE_INTENT_EVENT_KINDS = ["trade.intent_updated"] as const;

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

  const refreshList = useCallback(async () => {
    const res = await fetch("/api/v1/trade-intents", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { items?: TradeIntentView[] };
      if (data.items) setItems(data.items);
    }
  }, []);

  const handleIntentEvent = useCallback(
    (evt: IncomingStreamEvent) => {
      if (evt.kind !== "trade.intent_updated") return;
      void refreshList();
    },
    [refreshList]
  );

  useRealtimeStream({
    url: "/api/v1/notifications/stream",
    eventKinds: TRADE_INTENT_EVENT_KINDS,
    onEvent: handleIntentEvent,
    onFallbackPoll: refreshList,
  });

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
        const msg = data.error?.message ?? "接受交易意向失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      setConfirmDialog(null);
      const okMsg = `已接受意向并建立交易记录 ${data.transaction?.publicId ?? ""}（当前处于进行中）。`;
      setMessage(okMsg);
      toast.success("已接受意向并建立交易记录");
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
      toast.success("已拒绝该交易意向");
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
      toast.success("已撤回交易意向");
      await refreshList();
    } catch {
      setError("网络请求失败");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <Tabs value={tab} onValueChange={(v) => setTab(v as "all" | "received" | "sent")}>
        <TabsList variant="pill">
          <TabsTrigger variant="pill" value="all">
            全部意向
          </TabsTrigger>
          <TabsTrigger variant="pill" value="received">
            我收到的（待决定）
          </TabsTrigger>
          <TabsTrigger variant="pill" value="sent">
            我发起的
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <Alert variant="info" className="text-xs leading-relaxed">
        交易意向仅用于双方初步确认合作意愿，接受建单后将进入轻量交易记录工具。HelloPit 仅提供信息展示与记录协作，不提供站内支付、资金托管或第三方担保服务。
      </Alert>

      {message ? (
        <Alert variant="success" className="text-xs">
          {message}
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState compact title="暂无匹配意向" description="暂无匹配的交易意向记录。" />
      ) : (
        <ul className="space-y-3">
          {filtered.map((item) => {
            const isFocused = focusPublicId === item.publicId;
            return (
              <li key={item.publicId}>
                <Card
                  className={cn(
                    "space-y-2.5 p-4 text-xs",
                    isFocused && "border-[var(--hp-accent)] bg-[var(--hp-accent-soft)]/35"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[var(--hp-text-muted)]">
                        #{item.publicId}
                      </span>
                      <Link
                        href={`/t/${encodeURIComponent(item.topicPublicId)}`}
                        className="text-sm font-semibold text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
                      >
                        {item.topicTitle}
                      </Link>
                      <TradeTypeBadge kind={item.tradeKind} />
                    </div>
                    <TradeIntentStatusBadge status={item.status} />
                  </div>

                  <div className="grid gap-1.5 text-[var(--hp-text-muted)] sm:grid-cols-2">
                    <div>
                      <TradePartyIdentity party={item.buyer} roleLabel="买方" />
                    </div>
                    <div>
                      <TradePartyIdentity party={item.seller} roleLabel="卖方" />
                    </div>
                    <div className="tabular-nums">{`发起时间：${formatDateTimeCn(item.createdAt)}`}</div>
                    <div className="tabular-nums">{`有效截止：${formatDateTimeCn(item.expiresAt)}`}</div>
                  </div>

                  {item.note ? (
                    <div className="rounded-[var(--hp-radius-sm)] bg-[var(--hp-surface-sunken)] px-3 py-2 text-[var(--hp-text-primary)]">
                      {`留言：${item.note}`}
                    </div>
                  ) : null}

                  {item.decisionReason && item.status !== "Pending" ? (
                    <p className="text-xs text-[var(--hp-text-muted)]">
                      {`处理说明：${formatTradeIntentDecisionReason(item.decisionReason)}`}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {item.status === "Pending" && item.viewerPerspective === "received" ? (
                      <>
                        <Button
                          type="button"
                          size="xs"
                          loading={busyId === item.publicId}
                          disabled={busyId !== null}
                          onClick={() => void handleAccept(item.publicId, false)}
                        >
                          接受并建单
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          disabled={busyId !== null}
                          onClick={() => void handleDecline(item.publicId)}
                        >
                          拒绝意向
                        </Button>
                      </>
                    ) : null}

                    {item.status === "Pending" && item.viewerPerspective === "sent" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={busyId !== null}
                        onClick={() => void handleWithdraw(item.publicId)}
                      >
                        撤回意向
                      </Button>
                    ) : null}

                    {item.transactionPublicId ? (
                      <Link
                        href={`/transactions/${encodeURIComponent(item.transactionPublicId)}`}
                        className={cn(
                          buttonVariants({ variant: "secondary", size: "xs" }),
                          "font-mono text-[11px]"
                        )}
                      >
                        {`进入交易工作台：${item.transactionPublicId}`}
                      </Link>
                    ) : null}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirmDialog !== null}
        onOpenChange={(next) => !next && setConfirmDialog(null)}
        title={`防误操作二次确认：已有 ${confirmDialog?.activeTransactionCount ?? 0} 笔进行中的交易`}
        description={`该交易帖当前已有 ${confirmDialog?.activeTransactionCount ?? 0} 笔进行中的交易记录。若属单件商品请勿重复承诺；若属多库存商品或持续服务容量允许，请确认并发起第 ${(confirmDialog?.activeTransactionCount ?? 0) + 1} 笔独立交易。`}
        confirmText="确认并发起新交易"
        loading={confirmDialog !== null && busyId === confirmDialog.intentPublicId}
        onConfirm={() =>
          confirmDialog ? handleAccept(confirmDialog.intentPublicId, true) : undefined
        }
      />
    </div>
  );
}
