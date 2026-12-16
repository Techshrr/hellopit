"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
import {
  CompletionConfirmation,
  ProgressUpdate,
  TradePartyIdentity,
  TradeStatusBadge,
  TradeTypeBadge,
  TransactionTimeline,
} from "@/components/business";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Input,
  List,
  ListItem,
  NativeSelect,
  Textarea,
  toast,
} from "@/components/ui";
import type {
  TradeTransactionDetailView,
  TransactionReviewPanelView,
} from "@/modules/marketplace";
import {
  formatCompletionClaimStatus,
  formatDateTimeCn,
  formatReviewSentiment,
} from "@/shared/copy/labels";

export interface TransactionDetailClientProps {
  initialTransaction: TradeTransactionDetailView;
  initialReviews?: TransactionReviewPanelView;
  viewerPublicId: string;
}

const TX_DETAIL_EVENT_KINDS = [
  "trade.progress_created",
  "trade.transaction_updated",
  "trade.review_updated",
  "trade.report_updated",
] as const;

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
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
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

  const syncTransactionInPlace = useCallback(async () => {
    const res = await fetch(
      `/api/v1/transactions/${encodeURIComponent(tx.publicId)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return;
    const data = (await res.json().catch(() => ({}))) as {
      transaction?: TradeTransactionDetailView;
    };
    if (!data.transaction) return;
    setTx(data.transaction);
    if (data.transaction.status === "Completed") {
      const revRes = await fetch(
        `/api/v1/transactions/${encodeURIComponent(data.transaction.publicId)}/reviews`,
        { cache: "no-store" }
      );
      const revData = (await revRes.json().catch(() => ({}))) as {
        reviews?: TransactionReviewPanelView;
      };
      if (revRes.ok && revData.reviews) {
        setReviewsPanel(revData.reviews);
      }
    }
  }, [tx.publicId]);

  const handleTxRealtimeEvent = useCallback(
    (evt: IncomingStreamEvent) => {
      if (!("payload" in evt)) return;
      const payload = evt.payload as Record<string, unknown>;
      if (
        payload.transactionPublicId &&
        payload.transactionPublicId !== tx.publicId
      ) {
        return;
      }
      void syncTransactionInPlace();
    },
    [tx.publicId, syncTransactionInPlace]
  );

  useRealtimeStream({
    url: "/api/v1/notifications/stream",
    eventKinds: TX_DETAIL_EVENT_KINDS,
    onEvent: handleTxRealtimeEvent,
    onFallbackPoll: syncTransactionInPlace,
  });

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
        const msg = data.error?.message ?? "操作失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      setTx(data.transaction);
      setMessage(okText);
      toast.success("交易状态已更新");
      setClaimNote("");
      setRejectReason("");
      setCancelReason("");
      setCancelConfirmOpen(false);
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
      <Alert variant="warning" className="text-xs">
        {tx.disclaimerText}
      </Alert>

      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[var(--hp-text-muted)]">交易 #{tx.publicId}</span>
              <TradeTypeBadge kind={tx.tradeKind} />
              <Badge variant="subtle">我的身份：{tx.viewerRole === "buyer" ? "买方" : "卖方"}</Badge>
            </div>
            <h1 className="text-base font-semibold text-[var(--hp-text-primary)]">
              <Link
                href={`/t/${encodeURIComponent(tx.topicPublicId)}`}
                className="text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
              >
                {tx.topicTitle}
              </Link>
            </h1>
          </div>
          <TradeStatusBadge status={tx.status} />
        </div>

        <div className="grid gap-2 border-t border-[var(--hp-divider)] pt-3 text-[var(--hp-text-muted)] sm:grid-cols-2">
          <div>
            <TradePartyIdentity party={tx.buyer} roleLabel="买方主体" />
          </div>
          <div>
            <TradePartyIdentity party={tx.seller} roleLabel="卖方主体" />
          </div>
          <div className="tabular-nums">
            {`参考价格快照：${
              tx.priceAmountSnapshot && tx.currencySnapshot
                ? `${
                    tx.priceAmountSnapshot.includes(".")
                      ? tx.priceAmountSnapshot.replace(/\.?0+$/, "")
                      : tx.priceAmountSnapshot
                  } ${tx.currencySnapshot}`
                : "未固定金额"
            }${tx.isNegotiableSnapshot ? "（可议价）" : ""}`}
          </div>
          <div className="tabular-nums">{`最近有效活动：${formatDateTimeCn(tx.lastMeaningfulActivityAt)} UTC`}</div>
        </div>

        {tx.merchantSuspensionNotice ? (
          <Alert variant="error" className="text-xs">
            {tx.merchantSuspensionNotice.message}
          </Alert>
        ) : null}

        {tx.status === "Cancelled" && tx.cancelledByRoleLabel ? (
          <Alert variant="error" title={tx.cancelledByRoleLabel} className="text-xs">
            <p>{`终止原因：${tx.cancelReason}`}</p>
            <p className="mt-0.5 text-[11px] opacity-90">
              声明：单方终止仅结束 HelloPit 轻量交易记录，不代表线下合同解除或平台裁定。
            </p>
          </Alert>
        ) : null}
      </Card>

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

      {tx.status === "InProgress" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>发起完成确认声明</CardTitle>
              <CardDescription>
                声明后需另一方在有效期内明确确认才可进入已完成；超时将自动退回进行中，绝不推定成交。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                rows={2}
                maxLength={500}
                value={claimNote}
                onChange={(e) => setClaimNote(e.target.value)}
                placeholder="完成说明备注（可选）"
                className="min-h-[60px] text-xs"
              />
              <Button
                type="button"
                size="sm"
                loading={busy}
                onClick={() =>
                  void postAction(
                    `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/completion-claims`,
                    { note: claimNote.trim() || undefined },
                    "已提交完成确认声明，等待对手方确认。"
                  )
                }
              >
                声明交易已完成
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>单方终止记录（仅进行中可操作）</CardTitle>
              <CardDescription>
                进入不可逆的已取消终态；仅表示单方面结束平台交易记录。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input
                type="text"
                size="sm"
                maxLength={500}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="请填写终止原因（必填，至少 2 个字符）"
              />
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy || cancelReason.trim().length < 2}
                onClick={() => setCancelConfirmOpen(true)}
              >
                单方终止此交易记录
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tx.status === "CompletionPending" && pendingClaim ? (
        <CompletionConfirmation
          claim={pendingClaim}
          isViewerClaimantParty={isViewerClaimantParty}
          actions={
            isViewerClaimantParty ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void postAction(
                    `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/completion-claims/${encodeURIComponent(pendingClaim.publicId)}/withdraw`,
                    {},
                    "已撤回完成声明，交易返回进行中。"
                  )
                }
              >
                撤回我的完成声明
              </Button>
            ) : (
              <div className="space-y-2 w-full sm:w-auto">
                {isViewerSameActor ? (
                  <p className="text-xs font-medium text-[var(--hp-error-fg)]">
                    安全拦截：同一操作人账号禁止同时发起并确认完成。
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || isViewerSameActor}
                    onClick={() =>
                      void postAction(
                        `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/completion-claims/${encodeURIComponent(pendingClaim.publicId)}/confirm`,
                        {},
                        "已确认交易完成。"
                      )
                    }
                  >
                    确认交易已完成
                  </Button>
                  <Input
                    type="text"
                    size="sm"
                    maxLength={500}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="退回继续交易原因（必填）"
                    className="w-48"
                  />
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={busy || rejectReason.trim().length < 2}
                    onClick={() =>
                      void postAction(
                        `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/completion-claims/${encodeURIComponent(pendingClaim.publicId)}/reject`,
                        { reason: rejectReason.trim() },
                        "已退回继续交易（进行中）。"
                      )
                    }
                  >
                    退回继续交易
                  </Button>
                </div>
              </div>
            )
          }
        />
      ) : null}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>{`受控联系方式交换（${tx.contactDisclosures.length}）`}</CardTitle>
            <CardDescription>
              按单笔交易授权交换，绝不进入公开搜索或邮件正文；撤回后或交易进入已完成、已取消、已过期终态后自动停止展示明文。
            </CardDescription>
          </div>
          {tx.contactsHiddenByTerminalStatus ? (
            <Badge variant="neutral">终态已默认隐藏联系方式明文</Badge>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-3">
          {tx.status === "InProgress" ? (
            <div className="grid gap-2 sm:grid-cols-3">
              <NativeSelect
                selectSize="sm"
                value={contactChannel}
                onChange={(e) =>
                  setContactChannel(
                    e.target.value as "email" | "telegram" | "whatsapp" | "phone" | "other"
                  )
                }
              >
                <option value="telegram">Telegram</option>
                <option value="email">电子邮箱</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="phone">联系电话</option>
                <option value="other">其他约定渠道</option>
              </NativeSelect>
              <Input
                type="text"
                size="sm"
                maxLength={300}
                value={contactValue}
                onChange={(e) => setContactValue(e.target.value)}
                placeholder="联系方式内容（如社交账号或邮箱）"
              />
              <div className="flex gap-2">
                <Input
                  type="text"
                  size="sm"
                  maxLength={300}
                  value={contactNote}
                  onChange={(e) => setContactNote(e.target.value)}
                  placeholder="备注（可选）"
                  className="flex-1"
                />
                <Button
                  type="button"
                  size="sm"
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
                >
                  授权披露
                </Button>
              </div>
            </div>
          ) : null}

          {tx.contactDisclosures.length === 0 ? (
            <p className="text-xs text-[var(--hp-text-muted)]">暂无单笔联系方式披露记录。</p>
          ) : (
            <List className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)]">
              {tx.contactDisclosures.map((c) => {
                const isOwn =
                  c.discloserParty.partyType === viewerParty.partyType &&
                  c.discloserParty.partyId === viewerParty.partyId;
                return (
                  <ListItem key={c.publicId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-[var(--hp-text-primary)]">
                        {c.discloserParty.displayName}
                      </span>
                      <Badge variant="subtle">{c.channelTypeLabel}</Badge>
                      {c.revoked ? (
                        <span className="text-[var(--hp-text-muted)]">
                          （已撤回授权，明文已停止展示）
                        </span>
                      ) : c.hiddenByTerminalStatus || c.contactValue === null ? (
                        <span className="text-[var(--hp-text-muted)]">
                          （交易已进入终态，明文已自动隐藏）
                        </span>
                      ) : (
                        <span className="font-mono text-[var(--hp-text-primary)]">
                          {c.contactValue}
                        </span>
                      )}
                    </div>
                    {isOwn && !c.revoked && !c.hiddenByTerminalStatus ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={busy}
                        onClick={() =>
                          void postAction(
                            `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/contacts/${encodeURIComponent(c.publicId)}/revoke`,
                            {},
                            "已撤回该条联系方式后续访问授权。"
                          )
                        }
                      >
                        撤回授权
                      </Button>
                    ) : null}
                  </ListItem>
                );
              })}
            </List>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{`追加式交易进度备注（${tx.progressUpdates.length}）`}</CardTitle>
          <CardDescription>
            参与方自主填写的自述记录（不代表平台核验），限频防刷并不可删改，绝不自动改变交易主状态或顶帖。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {tx.status === "InProgress" || tx.status === "CompletionPending" ? (
            <div className="flex flex-wrap gap-2">
              <Input
                type="text"
                size="sm"
                maxLength={1000}
                value={progressBody}
                onChange={(e) => setProgressBody(e.target.value)}
                placeholder="补充当前交付、沟通或对接进度（2–1000 字）"
                className="flex-1"
              />
              <Button
                type="button"
                size="sm"
                disabled={busy || progressBody.trim().length < 2}
                onClick={() =>
                  void postAction(
                    `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/progress`,
                    { body: progressBody.trim() },
                    "已追加交易进度备注。"
                  )
                }
              >
                追加进度
              </Button>
            </div>
          ) : null}

          {tx.progressUpdates.length === 0 ? (
            <p className="text-xs text-[var(--hp-text-muted)]">暂无进度备注记录。</p>
          ) : (
            <div className="space-y-2">
              {tx.progressUpdates.map((p) => (
                <ProgressUpdate key={p.publicId} update={p} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{`完成确认声明历史（${tx.claims.length}）`}</CardTitle>
        </CardHeader>
        <CardContent>
          {tx.claims.length === 0 ? (
            <p className="text-xs text-[var(--hp-text-muted)]">暂无完成确认声明记录。</p>
          ) : (
            <List>
              {tx.claims.map((c) => (
                <ListItem key={c.publicId} className="px-0 py-2 text-xs text-[var(--hp-text-secondary)]">
                  <span className="font-mono">#{c.publicId}</span> · {formatCompletionClaimStatus(c.status)} ·{" "}
                  {c.claimantParty.displayName}
                  {c.responseReason ? ` · ${c.responseReason}` : ""}
                </ListItem>
              ))}
            </List>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>双盲双向交易评价（仅已完成交易）</CardTitle>
            <CardDescription>
              {reviewsPanel?.disclaimerText ??
                "评价与商家信誉均源于参与方个人体验，不代表 HelloPit 核验或担保，且与账户信任等级、社区积分及商家认证完全独立。"}
            </CardDescription>
          </div>
          {reviewsPanel?.reviewDeadline ? (
            <span className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
              {`评价/公开截止：${formatDateTimeCn(reviewsPanel.reviewDeadline)} UTC`}
            </span>
          ) : null}
        </CardHeader>
        <CardContent>
          {tx.status !== "Completed" ? (
            <p className="text-xs text-[var(--hp-text-muted)]">
              当前交易尚未进入已完成状态，暂不支持提交双盲评价。
            </p>
          ) : (
            <div className="space-y-3">
              {reviewsPanel?.canSubmitReview ? (
                <div className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] p-3">
                  <div className="flex flex-wrap gap-2">
                    <NativeSelect
                      selectSize="sm"
                      aria-label="交易评价倾向"
                      value={reviewSentiment}
                      onChange={(e) =>
                        setReviewSentiment(e.target.value as "positive" | "neutral" | "negative")
                      }
                      className="w-24"
                    >
                      <option value="positive">好评</option>
                      <option value="neutral">中评</option>
                      <option value="negative">差评</option>
                    </NativeSelect>
                    <Input
                      type="text"
                      size="sm"
                      maxLength={1000}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="请客观填写交易体验（2–1000 字；提交后不可更改或删除）"
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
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
                          const msg = data.reviews.counterpartyReview
                            ? "双方均已提交，评价已同步公开。"
                            : "评价已提交进入双盲等待期（对方完成评价或过窗后自动公开）。";
                          setMessage(msg);
                          toast.success("评价已提交");
                        } catch {
                          setError("网络请求失败");
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      提交评价
                    </Button>
                  </div>
                </div>
              ) : null}

              {reviewsPanel?.myReview ? (
                <Card variant="sunken" className="p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--hp-text-muted)]">
                    <span>
                      我的评价：{formatReviewSentiment(reviewsPanel.myReview.sentiment)}（
                      {reviewsPanel.myReview.visibilityStatus === "published" ? "已公开" : "双盲等待中"}）
                    </span>
                    <span className="tabular-nums">权重：{reviewsPanel.myReview.weightFactor}</span>
                  </div>
                  <p className="mt-1 break-words text-[var(--hp-text-primary)]">
                    {reviewsPanel.myReview.comment}
                  </p>
                  {reviewsPanel.myReview.replyBody ? (
                    <p className="mt-1.5 rounded bg-[var(--hp-surface)] px-2.5 py-1.5 text-[11px] text-[var(--hp-text-muted)]">
                      {`对方公开回复：${reviewsPanel.myReview.replyBody}`}
                    </p>
                  ) : null}
                </Card>
              ) : null}

              {reviewsPanel?.counterpartyReview ? (
                <Card className="space-y-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--hp-text-muted)]">
                    <span>
                      对方评价（{reviewsPanel.counterpartyReview.reviewerParty.displayName}）：
                      {formatReviewSentiment(reviewsPanel.counterpartyReview.sentiment)}
                    </span>
                    <span className="tabular-nums">权重：{reviewsPanel.counterpartyReview.weightFactor}</span>
                  </div>
                  <p className="break-words text-[var(--hp-text-primary)]">
                    {reviewsPanel.counterpartyReview.comment}
                  </p>
                  {reviewsPanel.counterpartyReview.replyBody ? (
                    <p className="rounded bg-[var(--hp-surface-sunken)] px-2.5 py-1.5 text-[11px] text-[var(--hp-text-secondary)]">
                      {`我的公开回复：${reviewsPanel.counterpartyReview.replyBody}`}
                    </p>
                  ) : reviewsPanel.counterpartyReview.canReply ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Input
                        type="text"
                        size="sm"
                        maxLength={500}
                        value={reviewReplyBody}
                        onChange={(e) => setReviewReplyBody(e.target.value)}
                        placeholder="追加 1 次公开回复（2–500 字，不可改删）"
                        className="flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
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
                            toast.success("已发布评价公开回复");
                          } catch {
                            setError("网络请求失败");
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        追加 1 次回复
                      </Button>
                    </div>
                  ) : null}
                </Card>
              ) : reviewsPanel?.counterpartyBlindPending ? (
                <p className="text-[11px] text-[var(--hp-text-muted)]">
                  对方已提交评价（当前处于双盲盲态，在您完成评价或评价窗口届满后同步公开）。
                </p>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>交易异常举报（仅限社区治理）</CardTitle>
            <CardDescription>
              无论交易处于进行中、已完成、已取消或已过期，参与方均可举报涉嫌欺诈、虚假信息或冒充行为。社区治理审核不会修改本笔交易状态、不会重开已完成的交易，也不构成现实合同或资金仲裁。
            </CardDescription>
          </div>
          <Link href="/moderation/my-reports" className="text-[11px] text-[var(--hp-accent)] hover:underline">
            查看我的举报进度 →
          </Link>
        </CardHeader>
        <CardContent className="space-y-2.5">
          <div className="flex flex-wrap gap-2">
            <NativeSelect
              selectSize="sm"
              aria-label="举报异常类型"
              value={reportCategory}
              onChange={(e) => setReportCategory(e.target.value)}
              className="w-52"
            >
              <option value="fraud">涉嫌欺诈或骗取财物</option>
              <option value="false_info">虚假交易信息或误导承诺</option>
              <option value="merchant_impersonation">冒充商家或伪造主体资质</option>
              <option value="harassment">恶意骚扰、威胁或不当言行</option>
              <option value="identity_spoofing">身份冒用或异常多号刷单</option>
              <option value="prohibited_item_or_service">发布违规违禁商品或服务</option>
              <option value="other_severe_violation">其他严重违反社区规则行为</option>
            </NativeSelect>
            <Input
              type="text"
              size="sm"
              maxLength={500}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="请描述异常事实（5–500 字，勿包含外部密码或隐私证件原文）"
              className="min-w-[200px] flex-1"
            />
            <Button
              type="button"
              variant="destructive"
              size="sm"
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
                  const msg = `交易异常举报已受理（编号 ${data.report.publicId}），请勿泄露审核内参。`;
                  setMessage(msg);
                  toast.success("已提交交易异常举报");
                } catch {
                  setError("网络请求失败");
                } finally {
                  setBusy(false);
                }
              }}
            >
              提交举报
            </Button>
          </div>
          {reportCreatedId ? (
            <Alert variant="success" className="text-xs">
              最新受理编号：<span className="font-mono">{reportCreatedId}</span>，可在{" "}
              <Link href="/moderation/my-reports" className="underline">
                我的举报记录
              </Link>{" "}
              追踪公开进度。
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{`不可篡改交易事件时间线（${tx.events.length}）`}</CardTitle>
        </CardHeader>
        <CardContent>
          <TransactionTimeline events={tx.events} />
        </CardContent>
      </Card>

      <ConfirmDialog
        open={cancelConfirmOpen}
        onOpenChange={setCancelConfirmOpen}
        title="确认单方终止该笔交易记录"
        description={`终止原因：${cancelReason.trim() || "-"}。进入已取消终态后不可恢复；单方取消仅结束平台交易记录，不代表线下合同解除或平台裁定。`}
        confirmText="确认终止记录"
        destructive
        loading={busy}
        onConfirm={() =>
          postAction(
            `/api/v1/transactions/${encodeURIComponent(tx.publicId)}/cancel`,
            { reason: cancelReason.trim() },
            "已单方面终止该笔交易记录。"
          )
        }
      />
    </div>
  );
}
