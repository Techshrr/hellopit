import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Store, User } from "lucide-react";
import { Alert, Badge, Card } from "@/components/ui";
import { cn } from "@/design-system";
import type {
  TradeCompletionClaimView,
  TradeIntentStatus,
  TradePartyDisplay,
  TradeProgressUpdateView,
  TradeTransactionEventView,
  TradeTransactionStatus,
  TradeTransactionSummaryView,
} from "@/modules/marketplace";
import {
  formatDateTimeCn,
  formatTradeEventReason,
  formatTradeIntentStatus,
  formatTradeKind,
  formatTransactionStatus,
} from "@/shared/copy/labels";

export function TradeTypeBadge({
  kind,
  className,
}: {
  kind: string;
  className?: string;
}) {
  return (
    <Badge variant="trade" className={className}>
      {formatTradeKind(kind)}
    </Badge>
  );
}

export function TradeStatusBadge({
  status,
  className,
}: {
  status: TradeTransactionStatus | string;
  className?: string;
}) {
  const variant =
    status === "Completed"
      ? "success"
      : status === "CompletionPending"
        ? "warning"
        : status === "Cancelled"
          ? "danger"
          : status === "InProgress"
            ? "info"
            : "neutral";
  return (
    <Badge variant={variant} className={className}>
      {formatTransactionStatus(status)}
    </Badge>
  );
}

export function TradeIntentStatusBadge({
  status,
  className,
}: {
  status: TradeIntentStatus | string;
  className?: string;
}) {
  const variant =
    status === "Accepted"
      ? "success"
      : status === "Pending"
        ? "warning"
        : status === "Declined"
          ? "danger"
          : "neutral";
  return (
    <Badge variant={variant} className={className}>
      {formatTradeIntentStatus(status)}
    </Badge>
  );
}

export function TradePartyIdentity({
  party,
  roleLabel,
  className,
}: {
  party: TradePartyDisplay;
  roleLabel?: string;
  className?: string;
}) {
  const href =
    party.partyType === "merchant" && party.slug
      ? `/merchants/${encodeURIComponent(party.slug)}`
      : party.partyType === "member" && party.slug
        ? `/u/${encodeURIComponent(party.slug)}`
        : null;

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-xs", className)}>
      {roleLabel ? <span className="text-[var(--hp-text-muted)]">{roleLabel}：</span> : null}
      <span className="inline-flex items-center gap-1 font-medium text-[var(--hp-text-primary)]">
        {party.partyType === "merchant" ? (
          <Store className="h-3.5 w-3.5 text-[var(--hp-success-fg)]" aria-hidden="true" />
        ) : (
          <User className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
        )}
        {href ? (
          <Link href={href} className="text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline">
            {party.displayName}
          </Link>
        ) : (
          <span>{party.displayName}</span>
        )}
      </span>
      <Badge variant="subtle">{party.partyType === "merchant" ? "商家主体" : "个人会员"}</Badge>
    </span>
  );
}

export function TradeTransactionCard({
  transaction,
  className,
}: {
  transaction: TradeTransactionSummaryView;
  className?: string;
}) {
  return (
    <Card className={cn("p-4 transition-colors hover:border-[var(--hp-border-strong)]", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <TradeTypeBadge kind={transaction.tradeKind} />
            <TradeStatusBadge status={transaction.status} />
            <Link
              href={`/transactions/${transaction.publicId}`}
              className="text-sm font-semibold text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
            >
              {transaction.topicTitle}
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--hp-text-muted)]">
            <TradePartyIdentity party={transaction.buyer} roleLabel="买方" />
            <TradePartyIdentity party={transaction.seller} roleLabel="卖方" />
          </div>
        </div>

        <div className="text-right text-xs text-[var(--hp-text-muted)]">
          <div className="font-mono">{transaction.publicId}</div>
          <div className="mt-0.5 tabular-nums">{formatDateTimeCn(transaction.lastMeaningfulActivityAt)}</div>
        </div>
      </div>
    </Card>
  );
}

export function TransactionTimeline({
  events,
  className,
}: {
  events: TradeTransactionEventView[];
  className?: string;
}) {
  if (events.length === 0) {
    return (
      <p className="text-xs text-[var(--hp-text-muted)]">暂无状态变更流水。</p>
    );
  }

  return (
    <ol className={cn("relative space-y-3 border-l border-[var(--hp-border)] pl-4", className)}>
      {events.map((ev) => (
        <li key={ev.id} className="relative text-xs">
          <span
            aria-hidden="true"
            className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[var(--hp-surface)] bg-[var(--hp-accent)]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-[var(--hp-text-primary)]">
              {ev.fromStatus ? `${formatTransactionStatus(ev.fromStatus)} → ` : ""}
              {formatTransactionStatus(ev.toStatus)}
            </span>
            <span className="text-[var(--hp-text-muted)] tabular-nums">
              {formatDateTimeCn(ev.createdAt)}
            </span>
          </div>
          {ev.actorUsername || ev.reason ? (
            <p className="mt-0.5 text-[var(--hp-text-secondary)]">
              {ev.actorUsername ? `操作人 @${ev.actorUsername}` : ""}
              {ev.actorUsername && ev.reason ? " · " : ""}
              {formatTradeEventReason(ev.reason)}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export function ProgressUpdate({
  update,
  className,
}: {
  update: TradeProgressUpdateView;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/50 p-3 space-y-1.5 text-xs",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TradePartyIdentity party={update.authorParty} />
        <span className="text-[var(--hp-text-muted)] tabular-nums">
          {formatDateTimeCn(update.createdAt)}
        </span>
      </div>
      <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--hp-text-primary)]">
        {update.body}
      </p>
      <p className="text-[11px] text-[var(--hp-text-muted)]">{update.selfReportedDisclaimer}</p>
    </div>
  );
}

export function CompletionConfirmation({
  claim,
  isViewerClaimantParty,
  actions,
  className,
}: {
  claim: TradeCompletionClaimView;
  isViewerClaimantParty: boolean;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <Alert
      variant="warning"
      icon={<Clock className="h-4 w-4" />}
      title="完成确认进行中"
      className={className}
      action={actions}
    >
      <div className="space-y-1 text-xs">
        <p>
          发起方：{claim.claimantParty.displayName}
          {claim.claimantActorUsername ? `（@${claim.claimantActorUsername}）` : ""}
          {isViewerClaimantParty ? "（己方声明）" : "（待我方确认）"}
        </p>
        {claim.note ? <p>说明：{claim.note}</p> : null}
        <p className="inline-flex items-center gap-1 opacity-85 tabular-nums">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          <span>确认截止：{formatDateTimeCn(claim.expiresAt)}（超时自动退回进行中）</span>
        </p>
      </div>
    </Alert>
  );
}
