import * as React from "react";
import Link from "next/link";
import { Building2, ExternalLink, ShieldCheck, Store, UserCheck } from "lucide-react";
import { Alert, Badge, Card } from "@/components/ui";
import { cn } from "@/design-system";
import type {
  MerchantOperatingStatus,
  MerchantSummaryView,
  PublicMerchantBadgeSummary,
  PublicMerchantProfileView,
} from "@/modules/merchant";
import {
  formatDateTimeCn,
  formatMerchantOperatingStatus,
  formatMerchantRole,
  formatMerchantType,
} from "@/shared/copy/labels";

export function MerchantVerificationBadge({
  merchantType,
  badgeScope,
  className,
}: {
  merchantType: "individual" | "business";
  badgeScope?: string;
  className?: string;
}) {
  return (
    <Badge variant="success" className={className}>
      {merchantType === "business" ? (
        <Building2 className="h-3 w-3" aria-hidden="true" />
      ) : (
        <UserCheck className="h-3 w-3" aria-hidden="true" />
      )}
      <span>
        {merchantType === "business" ? "认证企业商家" : "认证个人商家"}
        {badgeScope ? ` · ${badgeScope}` : ""}
      </span>
    </Badge>
  );
}

export function MerchantStatusBadge({
  status,
  className,
}: {
  status: MerchantOperatingStatus | string;
  className?: string;
}) {
  const variant =
    status === "verified"
      ? "success"
      : status === "suspended"
        ? "danger"
        : status === "pending_verification"
          ? "warning"
          : "neutral";
  return (
    <Badge variant={variant} className={className}>
      {formatMerchantOperatingStatus(status)}
    </Badge>
  );
}

export function MerchantMemberRoleBadge({
  role,
  className,
}: {
  role: string;
  className?: string;
}) {
  const variant = role === "owner" ? "info" : role === "trade_manager" ? "success" : "neutral";
  return (
    <Badge variant={variant} className={className}>
      {formatMerchantRole(role)}
    </Badge>
  );
}

export function MerchantIdentity({
  merchant,
  showType = true,
  className,
}: {
  merchant: Pick<PublicMerchantBadgeSummary, "slug" | "displayName" | "merchantType" | "operatingStatus">;
  showType?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      <Link
        href={`/merchants/${encodeURIComponent(merchant.slug)}`}
        className="inline-flex items-center gap-1 font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
      >
        <Store className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
        <span>{merchant.displayName}</span>
      </Link>
      {showType ? (
        <Badge variant="outline">{formatMerchantType(merchant.merchantType)}</Badge>
      ) : null}
      <MerchantStatusBadge status={merchant.operatingStatus} />
    </span>
  );
}

export function MerchantProfileCard({
  merchant,
  reputationSummary,
  actions,
  className,
}: {
  merchant: PublicMerchantProfileView;
  reputationSummary?: {
    totalPublished: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    positiveRatePercent: number | null;
  } | null;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("p-5 space-y-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-[var(--hp-text-primary)]">
              {merchant.displayName}
            </h1>
            <MerchantStatusBadge status={merchant.operatingStatus} />
            <Badge variant="outline">{formatMerchantType(merchant.merchantType)}</Badge>
          </div>
          <p className="text-xs text-[var(--hp-text-muted)]">
            主页标识：<span className="font-mono">@{merchant.slug}</span>
            {merchant.verificationCountryCode ? ` · 认证地 ${merchant.verificationCountryCode}` : ""}
            {merchant.operatingCountryCode ? ` · 经营地 ${merchant.operatingCountryCode}` : ""}
          </p>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      {merchant.bio ? (
        <p className="text-[13px] leading-relaxed text-[var(--hp-text-secondary)]">{merchant.bio}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--hp-divider)] pt-3 text-xs text-[var(--hp-text-muted)]">
        <span className="inline-flex items-center gap-1 text-[var(--hp-success-fg)] font-medium">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{merchant.verificationFactBadgeLabel}</span>
        </span>
        {merchant.verifiedAt ? <span>认证于 {formatDateTimeCn(merchant.verifiedAt)}</span> : null}
        {merchant.publicWebsiteUrl ? (
          <a
            href={merchant.publicWebsiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[var(--hp-accent)] hover:underline"
          >
            <span>官方网站</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        ) : null}
      </div>

      {reputationSummary ? (
        <div className="grid grid-cols-2 gap-3 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/60 p-3 sm:grid-cols-4 text-xs">
          <div>
            <div className="text-[var(--hp-text-muted)]">已公开评价</div>
            <div className="mt-0.5 text-sm font-semibold text-[var(--hp-text-primary)] tabular-nums">
              {reputationSummary.totalPublished}
            </div>
          </div>
          <div>
            <div className="text-[var(--hp-text-muted)]">好评率</div>
            <div className="mt-0.5 text-sm font-semibold text-[var(--hp-success-fg)] tabular-nums">
              {reputationSummary.positiveRatePercent !== null
                ? `${reputationSummary.positiveRatePercent}%`
                : "暂无"}
            </div>
          </div>
          <div>
            <div className="text-[var(--hp-text-muted)]">好评 / 中评</div>
            <div className="mt-0.5 text-sm font-medium text-[var(--hp-text-primary)] tabular-nums">
              {reputationSummary.positiveCount} / {reputationSummary.neutralCount}
            </div>
          </div>
          <div>
            <div className="text-[var(--hp-text-muted)]">差评</div>
            <div className="mt-0.5 text-sm font-medium text-[var(--hp-error-fg)] tabular-nums">
              {reputationSummary.negativeCount}
            </div>
          </div>
        </div>
      ) : null}

      <Alert variant="neutral" className="text-xs">
        {merchant.disclaimerText}
      </Alert>
    </Card>
  );
}

export function MerchantDirectoryItem({
  merchant,
  action,
  className,
}: {
  merchant: Pick<
    MerchantSummaryView,
    "publicId" | "slug" | "displayName" | "merchantType" | "operatingStatus" | "bio" | "viewerRole"
  >;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--hp-surface-hover)]/65",
        className
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/merchants/${encodeURIComponent(merchant.slug)}`}
            className="text-sm font-medium text-[var(--hp-text-primary)] hover:text-[var(--hp-accent)] no-underline"
          >
            {merchant.displayName}
          </Link>
          <Badge variant="outline">{formatMerchantType(merchant.merchantType)}</Badge>
          <MerchantStatusBadge status={merchant.operatingStatus} />
          {merchant.viewerRole ? <MerchantMemberRoleBadge role={merchant.viewerRole} /> : null}
        </div>
        {merchant.bio ? (
          <p className="truncate text-xs text-[var(--hp-text-muted)]">{merchant.bio}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
