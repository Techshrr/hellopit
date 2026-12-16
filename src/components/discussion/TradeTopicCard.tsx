"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { TradeTypeBadge } from "@/components/business";
import {
  Alert,
  Badge,
  Button,
  Card,
  FormField,
  NativeSelect,
  Textarea,
  toast,
} from "@/components/ui";
import type { PublicTradeDetail, TradeStatus } from "@/modules/discussion";
import { formatDateTimeCn, formatTradeTopicStatus } from "@/shared/copy/labels";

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
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg = data.error?.message ?? "更新交易状态失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      toast.success(`交易状态已更新为「${formatTradeTopicStatus(targetStatus)}」`);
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
        const msg = data.error?.message ?? "发起交易意向失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      setIntentSuccess(data.intent?.publicId ?? "CREATED");
      setIntentNote("");
      setIntentOpen(false);
      toast.success("已提交交易意向，请等待发帖方确认");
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
    <Card className="mx-4 mt-3 border-[var(--hp-warning-border)] bg-[var(--hp-warning-bg)]/45 p-3.5 text-xs space-y-3">
      {trade.tradeStatus === "Disputed" ? (
        <Alert variant="error" className="text-xs font-medium">
          争议冻结警示：该交易主题当前处于争议核查冻结状态，回复功能已锁定，作者暂不可修改交易状态，请等待社区版主核查。
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <TradeTypeBadge kind={trade.tradeKind} />
          <span className="font-semibold text-[var(--hp-text-primary)] tabular-nums">
            {`价格：${priceText}`}
          </span>
        </div>

        <Badge
          variant={
            trade.tradeStatus === "Disputed"
              ? "danger"
              : trade.tradeStatus === "Active"
                ? "success"
                : "neutral"
          }
        >
          {`状态：${formatTradeTopicStatus(trade.tradeStatus)}`}
        </Badge>
      </div>

      {/* 外部联系方式严格由服务端按访问权限裁决后再传给视图 */}
      <div className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-3 py-2">
        {!trade.contact.hasContact ? (
          <p className="text-[var(--hp-text-muted)]">
            作者未填写外部联系方式，请通过下方公开回复沟通。
          </p>
        ) : trade.contact.contactVisible && trade.contact.contactInfo ? (
          <p className="font-mono text-[var(--hp-text-primary)]">
            {`外部联系方式：${trade.contact.contactInfo}`}
          </p>
        ) : (
          <p className="text-[var(--hp-text-muted)]">
            {trade.contact.requiredVisibility === "tl1"
              ? "外部联系方式仅对信任等级 1 级及以上已认证会员可见。"
              : "外部联系方式仅对已完成邮箱验证的登录会员可见。"}
          </p>
        )}
      </div>

      {isAuthor && trade.tradeStatus !== "Disputed" ? (
        <div className="flex flex-wrap items-center gap-2">
          {trade.tradeStatus === "Active" ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="xs"
                loading={busyStatus === "Completed"}
                disabled={busyStatus !== null}
                onClick={() => void handleTransition("Completed")}
              >
                标记为已成交
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                loading={busyStatus === "Closed"}
                disabled={busyStatus !== null}
                onClick={() => void handleTransition("Closed")}
              >
                关闭交易
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="xs"
              loading={busyStatus === "Active"}
              disabled={busyStatus !== null}
              onClick={() => void handleTransition("Active")}
            >
              重新激活（不顶帖）
            </Button>
          )}
        </div>
      ) : null}

      {error ? <Alert variant="error" className="text-xs">{error}</Alert> : null}

      {trade.tradeKind !== "deal" && trade.tradeStatus === "Active" ? (
        <div className="space-y-2 border-t border-[var(--hp-warning-border)]/70 pt-2.5">
          {canSubmitIntent ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="primary"
                  onClick={() => setIntentOpen((v) => !v)}
                >
                  {intentOpen ? "收起意向表单" : "发起交易意向"}
                </Button>
                <Link
                  href="/trade-intents"
                  className="text-xs text-[var(--hp-text-secondary)] underline hover:text-[var(--hp-text-primary)]"
                >
                  前往交易意向工作台
                </Link>
              </div>
              {intentOpen ? (
                <form
                  onSubmit={(e) => void handleSubmitIntent(e)}
                  className="space-y-2.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface)] p-3"
                >
                  {eligibleMerchants.length > 0 ? (
                    <FormField label="参与主体身份">
                      <NativeSelect
                        selectSize="sm"
                        value={intentMerchantPublicId}
                        onChange={(e) => setIntentMerchantPublicId(e.target.value)}
                      >
                        <option value="">以个人成员身份参与</option>
                        {eligibleMerchants.map((m) => (
                          <option key={m.publicId} value={m.publicId}>
                            {`代表认证商家：${m.displayName}`}
                          </option>
                        ))}
                      </NativeSelect>
                    </FormField>
                  ) : null}
                  <Textarea
                    rows={2}
                    maxLength={1000}
                    value={intentNote}
                    onChange={(e) => setIntentNote(e.target.value)}
                    placeholder="填写补充说明（如期望对接时间、配置需求等，提交后等待发帖方决定是否建单）"
                    className="min-h-[60px] text-xs"
                  />
                  <Button type="submit" size="xs" loading={intentBusy}>
                    确认提交交易意向
                  </Button>
                </form>
              ) : null}
              {intentSuccess ? (
                <Alert variant="success" className="text-xs">
                  {`交易意向 ${intentSuccess} 已提交，请前往 `}
                  <Link href={`/trade-intents?focus=${encodeURIComponent(intentSuccess)}`} className="font-medium underline">
                    交易意向工作台
                  </Link>
                  {" 查看处理进度。"}
                </Alert>
              ) : null}
            </div>
          ) : isAuthor ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Link
                href="/trade-intents?scope=received"
                className="font-medium text-[var(--hp-warning-fg)] underline"
              >
                管理收到的交易意向
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      {trade.statusHistory.length > 0 ? (
        <details className="text-[11px] text-[var(--hp-text-muted)]">
          <summary className="cursor-pointer transition-colors hover:text-[var(--hp-text-primary)]">
            {`查看交易状态变更记录（${trade.statusHistory.length}）`}
          </summary>
          <ul className="mt-1.5 space-y-1 pl-2">
            {trade.statusHistory.map((item, idx) => (
              <li key={`${item.createdAt}-${idx}`}>
                {`${formatDateTimeCn(item.createdAt)} · ${
                  item.actorRole === "system" ? "系统" : item.actorRole === "author" ? "作者" : item.actorRole
                }${
                  item.actorUsername ? `（${item.actorUsername}）` : ""
                }：${item.fromStatus ? formatTradeTopicStatus(item.fromStatus) : "新建"} -> ${formatTradeTopicStatus(item.toStatus)}`}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}
