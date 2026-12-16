"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Shield } from "lucide-react";
import { AuditLogViewer } from "@/components/business";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FormError,
  FormField,
  Input,
  List,
  ListItem,
  NativeSelect,
  Textarea,
  toast,
} from "@/components/ui";
import type { PublicModerationLogItem, PublicReportItem } from "@/modules/moderation";
import {
  formatModerationTargetType,
  formatReportCategory,
  formatReportStatus,
} from "@/shared/copy/labels";

type ActiveReportModalState =
  | {
      kind: "progress";
      reportPublicId: string;
      action: "under_review" | "needs_info";
      internalNote: string;
      publicText: string;
      error: string | null;
      busy: boolean;
    }
  | {
      kind: "resolve";
      reportPublicId: string;
      resolutionStatus: "resolved" | "dismissed";
      internalNote: string;
      publicText: string;
      error: string | null;
      busy: boolean;
    }
  | null;

export function ModerationWorkbenchClient({
  initialReports,
  initialLogs,
  nodes = [],
}: {
  initialReports: PublicReportItem[];
  initialLogs: PublicModerationLogItem[];
  nodes?: Array<{ slug: string; name: string }>;
}) {
  const router = useRouter();
  const [reports, setReports] = useState(initialReports);
  const [logs] = useState(initialLogs);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [modal, setModal] = useState<ActiveReportModalState>(null);

  const [topicId, setTopicId] = useState("");
  const [topicAction, setTopicAction] = useState("pin");
  const [targetNodeSlug, setTargetNodeSlug] = useState(nodes[0]?.slug ?? "");
  const [topicReason, setTopicReason] = useState("");
  const [topicBusy, setTopicBusy] = useState(false);

  const [muteAccountId, setMuteAccountId] = useState("");
  const [mutePreset, setMutePreset] = useState("24");
  const [muteCustomHours, setMuteCustomHours] = useState("48");
  const [muteReason, setMuteReason] = useState("");
  const [muteBusy, setMuteBusy] = useState(false);
  const effectiveMuteHours = mutePreset === "custom" ? Number(muteCustomHours) : Number(mutePreset);

  async function handleModalSubmit(e: FormEvent) {
    e.preventDefault();
    if (!modal || modal.busy) return;

    const note = modal.internalNote.trim();
    const pubText = modal.publicText.trim();

    if (!note) {
      setModal({ ...modal, error: "请填写内部审核记录或结论（仅治理团队可见）" });
      return;
    }
    if (modal.kind === "progress" && modal.action === "needs_info" && pubText.length < 2) {
      setModal({ ...modal, error: "要求补证时需填写面向举报人的补充说明要求（至少 2 字）" });
      return;
    }

    setModal({ ...modal, busy: true, error: null });
    setFeedback(null);

    try {
      const url = `/api/v1/moderation/reports/${encodeURIComponent(modal.reportPublicId)}`;
      const body =
        modal.kind === "progress"
          ? {
              action: modal.action,
              internalNote: note,
              publicPrompt: pubText || undefined,
            }
          : {
              resolutionStatus: modal.resolutionStatus,
              note,
              publicSummary: pubText || undefined,
            };

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg = json.error?.message ?? "处理举报失败";
        setModal({ ...modal, busy: false, error: msg });
        return;
      }

      if (modal.kind === "progress") {
        setReports((prev) =>
          prev.map((r) =>
            r.publicId === modal.reportPublicId
              ? {
                  ...r,
                  status: modal.action,
                  reporterVisibleStatus: modal.action,
                  publicSummary: pubText || r.publicSummary,
                }
              : r
          )
        );
        const text = `举报 ${modal.reportPublicId} 已推进为「${formatReportStatus(modal.action)}」`;
        setFeedback(text);
        toast.success(text);
      } else {
        setReports((prev) =>
          prev.map((r) =>
            r.publicId === modal.reportPublicId ? { ...r, status: modal.resolutionStatus } : r
          )
        );
        const text = `举报 ${modal.reportPublicId} 已更新为「${formatReportStatus(modal.resolutionStatus)}」`;
        setFeedback(text);
        toast.success(text);
      }

      setModal(null);
      router.refresh();
    } catch {
      setModal({ ...modal, busy: false, error: "网络请求失败" });
    }
  }

  async function handleTopicSubmit(e: FormEvent) {
    e.preventDefault();
    if (topicBusy) return;
    setTopicBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/moderation/topics/${encodeURIComponent(topicId.trim())}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: topicAction,
            targetNodeSlug: topicAction === "move" ? targetNodeSlug.trim() : undefined,
            reason: topicReason.trim(),
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg = json.error?.message ?? "执行帖子治理失败";
        setFeedback(msg);
        toast.error(msg);
        return;
      }
      const msg = `已完成帖子治理操作：${topicId}`;
      setFeedback(msg);
      toast.success(msg);
      router.refresh();
    } finally {
      setTopicBusy(false);
    }
  }

  async function handleMuteSubmit(e: FormEvent) {
    e.preventDefault();
    if (muteBusy) return;
    setMuteBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/v1/moderation/accounts/${encodeURIComponent(muteAccountId.trim())}/mute`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            durationHours: effectiveMuteHours,
            reason: muteReason.trim(),
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg = json.error?.message ?? "禁言操作失败";
        setFeedback(msg);
        toast.error(msg);
        return;
      }
      const msg = `账号 ${muteAccountId} 禁言状态已更新`;
      setFeedback(msg);
      toast.success(msg);
      router.refresh();
    } finally {
      setMuteBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? <Alert variant="info">{feedback}</Alert> : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Shield className="h-4 w-4 text-[var(--hp-accent)]" aria-hidden="true" />
              <span>帖子治理与移动版块</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleTopicSubmit(e)} className="space-y-3">
              <FormField label="帖子编号" required>
                <Input
                  size="sm"
                  required
                  value={topicId}
                  onChange={(e) => setTopicId(e.target.value)}
                  placeholder="输入帖子编号"
                />
              </FormField>
              <FormField label="治理动作" required>
                <NativeSelect
                  selectSize="sm"
                  value={topicAction}
                  onChange={(e) => setTopicAction(e.target.value)}
                >
                  <option value="pin">置顶帖子</option>
                  <option value="unpin">取消置顶</option>
                  <option value="sink">沉底帖子</option>
                  <option value="unsink">取消沉底</option>
                  <option value="lock">锁定回复</option>
                  <option value="unlock">解除锁定</option>
                  <option value="move">移动至其他版块</option>
                </NativeSelect>
              </FormField>
              {topicAction === "move" ? (
                <FormField label="目标版块" required>
                  {nodes.length > 0 ? (
                    <NativeSelect
                      selectSize="sm"
                      required
                      value={targetNodeSlug}
                      onChange={(e) => setTargetNodeSlug(e.target.value)}
                    >
                      {nodes.map((n) => (
                        <option key={n.slug} value={n.slug}>
                          {n.name}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Input
                      size="sm"
                      required
                      value={targetNodeSlug}
                      onChange={(e) => setTargetNodeSlug(e.target.value)}
                      placeholder="输入目标版块路径标识"
                    />
                  )}
                </FormField>
              ) : null}
              <FormField label="治理理由" required>
                <Input
                  size="sm"
                  required
                  value={topicReason}
                  onChange={(e) => setTopicReason(e.target.value)}
                  placeholder="填写操作依据与公开理由"
                />
              </FormField>
              <Button type="submit" size="sm" loading={topicBusy}>
                执行帖子治理
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>成员限时禁言</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleMuteSubmit(e)} className="space-y-3">
              <FormField label="目标会员编号" required>
                <Input
                  size="sm"
                  required
                  value={muteAccountId}
                  onChange={(e) => setMuteAccountId(e.target.value)}
                  placeholder="输入会员编号"
                />
              </FormField>
              <FormField label="禁言时长" required>
                <div className="space-y-2">
                  <NativeSelect
                    selectSize="sm"
                    value={mutePreset}
                    onChange={(e) => setMutePreset(e.target.value)}
                  >
                    <option value="1">1 小时</option>
                    <option value="12">12 小时</option>
                    <option value="24">24 小时（1 天）</option>
                    <option value="72">72 小时（3 天）</option>
                    <option value="168">168 小时（7 天）</option>
                    <option value="0">立即解除禁言</option>
                    <option value="custom">自定义小时数</option>
                  </NativeSelect>
                  {mutePreset === "custom" ? (
                    <Input
                      size="sm"
                      required
                      type="number"
                      min={0}
                      value={muteCustomHours}
                      onChange={(e) => setMuteCustomHours(e.target.value)}
                      placeholder="输入禁言小时数"
                    />
                  ) : null}
                </div>
              </FormField>
              <FormField label="禁言原因" required>
                <Input
                  size="sm"
                  required
                  value={muteReason}
                  onChange={(e) => setMuteReason(e.target.value)}
                  placeholder="填写治理依据"
                />
              </FormField>
              <Button type="submit" size="sm" loading={muteBusy}>
                执行禁言操作
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{`举报队列（${reports.length}）`}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {reports.length === 0 ? (
            <div className="p-4">
              <EmptyState compact title="暂无待处理举报" description="当前队列清空。" />
            </div>
          ) : (
            <List>
              {reports.map((r) => (
                <ListItem key={r.publicId} className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <Badge
                        variant={
                          r.status === "resolved"
                            ? "success"
                            : r.status === "dismissed"
                              ? "neutral"
                              : "warning"
                        }
                      >
                        {formatReportStatus(r.status)}
                      </Badge>
                      <span className="font-medium text-[var(--hp-text-primary)]">
                        {formatModerationTargetType(r.targetType)}{" "}
                        {r.targetType === "topic" ? (
                          <Link
                            href={`/t/${encodeURIComponent(r.targetPublicId)}`}
                            className="font-mono text-[var(--hp-accent-fg)] hover:underline"
                          >
                            #{r.targetPublicId}
                          </Link>
                        ) : r.targetType === "transaction" ? (
                          <Link
                            href={`/transactions/${encodeURIComponent(r.targetPublicId)}`}
                            className="font-mono text-[var(--hp-accent-fg)] hover:underline"
                          >
                            #{r.targetPublicId}
                          </Link>
                        ) : (
                          <span className="font-mono">#{r.targetPublicId}</span>
                        )}
                      </span>
                      {r.category ? <Badge variant="warning">{formatReportCategory(r.category)}</Badge> : null}
                      {r.relatedTopicPublicId ? (
                        <Link
                          href={`/t/${encodeURIComponent(r.relatedTopicPublicId)}`}
                          className="no-underline hover:opacity-80"
                        >
                          <Badge variant="subtle" className="font-mono">{`查看关联帖子 #${r.relatedTopicPublicId}`}</Badge>
                        </Link>
                      ) : null}
                      {r.relatedMerchantPublicId ? (
                        <Badge variant="subtle" className="font-mono">{`关联商家 #${r.relatedMerchantPublicId}`}</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-[var(--hp-text-secondary)]">
                      {`${r.reporterDisplayName}：${r.reason}`}
                    </p>
                  </div>

                  {r.status === "pending" || r.status === "under_review" || r.status === "needs_info" ? (
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      {r.status === "pending" ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() =>
                            setModal({
                              kind: "progress",
                              reportPublicId: r.publicId,
                              action: "under_review",
                              internalNote: "",
                              publicText: "",
                              error: null,
                              busy: false,
                            })
                          }
                        >
                          受理核查
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          setModal({
                            kind: "progress",
                            reportPublicId: r.publicId,
                            action: "needs_info",
                            internalNote: "",
                            publicText: "",
                            error: null,
                            busy: false,
                          })
                        }
                      >
                        要求补证
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="xs"
                        onClick={() =>
                          setModal({
                            kind: "resolve",
                            reportPublicId: r.publicId,
                            resolutionStatus: "resolved",
                            internalNote: "",
                            publicText: "",
                            error: null,
                            busy: false,
                          })
                        }
                      >
                        采纳处置
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        onClick={() =>
                          setModal({
                            kind: "resolve",
                            reportPublicId: r.publicId,
                            resolutionStatus: "dismissed",
                            internalNote: "",
                            publicText: "",
                            error: null,
                            busy: false,
                          })
                        }
                      >
                        驳回
                      </Button>
                    </div>
                  ) : null}
                </ListItem>
              ))}
            </List>
          )}
        </CardContent>
      </Card>

      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">
          {`不可篡改治理审计日志（最近 ${logs.length} 条）`}
        </h2>
        <AuditLogViewer logs={logs} />
      </section>

      <Dialog open={modal !== null} onOpenChange={(next) => !next && setModal(null)}>
        <DialogContent className="max-w-md">
          {modal ? (
            <form onSubmit={(e) => void handleModalSubmit(e)} className="space-y-4">
              <DialogHeader>
                <DialogTitle>
                  {modal.kind === "progress"
                    ? modal.action === "under_review"
                      ? "受理举报核查"
                      : "要求举报人补充说明"
                    : modal.resolutionStatus === "resolved"
                      ? "采纳举报并完成处置"
                      : "驳回该条举报"}
                </DialogTitle>
                <DialogDescription>
                  内部审核记录仅治理团队可见，绝不会透传给举报人；公开摘要将展示在用户的举报记录状态页。
                </DialogDescription>
              </DialogHeader>

              <FormField label="内部审核记录 / 结论" required>
                <Textarea
                  rows={3}
                  required
                  value={modal.internalNote}
                  onChange={(e) => setModal({ ...modal, internalNote: e.target.value, error: null })}
                  placeholder="填写内部审核记录（仅治理人员可见）"
                  autoFocus
                />
              </FormField>

              {modal.kind === "resolve" || modal.action === "needs_info" ? (
                <FormField
                  label={modal.kind === "progress" ? "面向举报人的补充说明要求" : "面向举报人的公开处置摘要"}
                  required={modal.kind === "progress" && modal.action === "needs_info"}
                  description={
                    modal.kind === "resolve" ? "留空则向举报人展示标准脱敏状态文案。" : undefined
                  }
                >
                  <Textarea
                    rows={2}
                    required={modal.kind === "progress" && modal.action === "needs_info"}
                    value={modal.publicText}
                    onChange={(e) => setModal({ ...modal, publicText: e.target.value, error: null })}
                    placeholder={
                      modal.kind === "progress"
                        ? "请说明需进一步核实的细节（至少 2 字符）"
                        : "可选公开处理说明"
                    }
                  />
                </FormField>
              ) : null}

              <FormError>{modal.error}</FormError>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setModal(null)} disabled={modal.busy}>
                  取消
                </Button>
                <Button type="submit" loading={modal.busy}>
                  确认提交
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
