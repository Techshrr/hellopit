"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type {
  PublicModerationLogItem,
  PublicReportItem,
} from "@/modules/moderation";

export function ModerationWorkbenchClient({
  initialReports,
  initialLogs,
}: {
  initialReports: PublicReportItem[];
  initialLogs: PublicModerationLogItem[];
}) {
  const router = useRouter();
  const [reports, setReports] = useState(initialReports);
  const [logs] = useState(initialLogs);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [topicId, setTopicId] = useState("");
  const [topicAction, setTopicAction] = useState("pin");
  const [targetNodeSlug, setTargetNodeSlug] = useState("");
  const [topicReason, setTopicReason] = useState("");

  const [muteAccountId, setMuteAccountId] = useState("");
  const [muteHours, setMuteHours] = useState("24");
  const [muteReason, setMuteReason] = useState("");

  async function handleProgressAction(
    reportPublicId: string,
    action: "under_review" | "needs_info"
  ) {
    const internalNote = window.prompt("填写内部审核记录（仅治理人员可见，绝不透传举报人）：") ?? "";
    if (!internalNote.trim()) return;
    let publicPrompt = "";
    if (action === "needs_info") {
      publicPrompt = window.prompt("填写面向举报人的补充说明要求：") ?? "";
      if (publicPrompt.trim().length < 2) return;
    }
    setFeedback(null);

    const res = await fetch(
      `/api/v1/moderation/reports/${encodeURIComponent(reportPublicId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          internalNote: internalNote.trim(),
          publicPrompt: publicPrompt.trim() || undefined,
        }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    if (!res.ok) {
      setFeedback(json.error?.message ?? "更新举报状态失败");
      return;
    }
    setReports((prev) =>
      prev.map((r) =>
        r.publicId === reportPublicId
          ? {
              ...r,
              status: action,
              reporterVisibleStatus: action,
              publicSummary: publicPrompt.trim() || r.publicSummary,
            }
          : r
      )
    );
    setFeedback(`举报 ${reportPublicId} 已推进为 ${action}`);
    router.refresh();
  }

  async function handleResolve(
    reportPublicId: string,
    resolutionStatus: "resolved" | "dismissed"
  ) {
    const note = window.prompt("填写内部审核结论（仅治理团队可见）：") ?? "";
    if (!note.trim()) return;
    const publicSummary =
      window.prompt("填写面向举报人的公开处置摘要（留空则使用标准脱敏文案）：") ?? "";
    setFeedback(null);

    const res = await fetch(
      `/api/v1/moderation/reports/${encodeURIComponent(reportPublicId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resolutionStatus,
          note: note.trim(),
          publicSummary: publicSummary.trim() || undefined,
        }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    if (!res.ok) {
      setFeedback(json.error?.message ?? "处理举报失败");
      return;
    }
    setReports((prev) =>
      prev.map((r) =>
        r.publicId === reportPublicId ? { ...r, status: resolutionStatus } : r
      )
    );
    setFeedback(`举报 ${reportPublicId} 已更新为 ${resolutionStatus}`);
    router.refresh();
  }

  async function handleTopicSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch(
      `/api/v1/moderation/topics/${encodeURIComponent(topicId.trim())}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: topicAction,
          targetNodeSlug:
            topicAction === "move" ? targetNodeSlug.trim() : undefined,
          reason: topicReason.trim(),
        }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    if (!res.ok) {
      setFeedback(json.error?.message ?? "执行主题治理失败");
      return;
    }
    setFeedback(`已执行 ${topicAction}：${topicId}`);
    router.refresh();
  }

  async function handleMuteSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch(
      `/api/v1/moderation/accounts/${encodeURIComponent(muteAccountId.trim())}/mute`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          durationHours: Number(muteHours),
          reason: muteReason.trim(),
        }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    if (!res.ok) {
      setFeedback(json.error?.message ?? "禁言操作失败");
      return;
    }
    setFeedback(`账号 ${muteAccountId} 禁言状态已更新`);
    router.refresh();
  }

  return (
    <div className="space-y-6 text-xs">
      {feedback ? (
        <div className="rounded border border-sky-200 bg-sky-50 px-3 py-2 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
          {feedback}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <form
          onSubmit={(e) => void handleTopicSubmit(e)}
          className="space-y-2 rounded border border-neutral-200 p-3 dark:border-neutral-800"
        >
          <h2 className="text-sm font-semibold">Topic 治理与节点移动</h2>
          <input
            required
            value={topicId}
            onChange={(e) => setTopicId(e.target.value)}
            placeholder="Topic Public ID"
            className="h-8 w-full rounded border border-neutral-300 px-2 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <select
            value={topicAction}
            onChange={(e) => setTopicAction(e.target.value)}
            className="h-8 w-full rounded border border-neutral-300 px-2 dark:border-neutral-700 dark:bg-neutral-800"
          >
            <option value="pin">置顶 (pin)</option>
            <option value="unpin">取消置顶 (unpin)</option>
            <option value="sink">下沉 (sink)</option>
            <option value="unsink">取消下沉 (unsink)</option>
            <option value="lock">锁定回复 (lock)</option>
            <option value="unlock">解除锁定 (unlock)</option>
            <option value="move">移动 Node (move)</option>
          </select>
          {topicAction === "move" ? (
            <input
              required
              value={targetNodeSlug}
              onChange={(e) => setTargetNodeSlug(e.target.value)}
              placeholder="目标 Node Slug"
              className="h-8 w-full rounded border border-neutral-300 px-2 dark:border-neutral-700 dark:bg-neutral-800"
            />
          ) : null}
          <input
            required
            value={topicReason}
            onChange={(e) => setTopicReason(e.target.value)}
            placeholder="治理理由"
            className="h-8 w-full rounded border border-neutral-300 px-2 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <button
            type="submit"
            className="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
          >
            执行 Topic 治理
          </button>
        </form>

        <form
          onSubmit={(e) => void handleMuteSubmit(e)}
          className="space-y-2 rounded border border-neutral-200 p-3 dark:border-neutral-800"
        >
          <h2 className="text-sm font-semibold">Member 限时禁言</h2>
          <input
            required
            value={muteAccountId}
            onChange={(e) => setMuteAccountId(e.target.value)}
            placeholder="目标用户 Public ID"
            className="h-8 w-full rounded border border-neutral-300 px-2 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <input
            required
            type="number"
            min={0}
            value={muteHours}
            onChange={(e) => setMuteHours(e.target.value)}
            placeholder="禁言小时数（0 表示解除）"
            className="h-8 w-full rounded border border-neutral-300 px-2 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <input
            required
            value={muteReason}
            onChange={(e) => setMuteReason(e.target.value)}
            placeholder="禁言原因"
            className="h-8 w-full rounded border border-neutral-300 px-2 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <button
            type="submit"
            className="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
          >
            执行禁言操作
          </button>
        </form>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">{`举报队列（${reports.length}）`}</h2>
        {reports.length === 0 ? (
          <p className="text-neutral-500">暂无举报记录。</p>
        ) : (
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {reports.map((r) => (
              <li key={r.publicId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="space-y-0.5">
                  <div>
                    <span className="font-mono font-medium">{`[${r.status}] ${r.targetType}:${r.targetPublicId}`}</span>
                    {r.category ? (
                      <span className="ml-2 rounded bg-amber-100 px-1 py-0.5 text-[10px] text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                        {r.category}
                      </span>
                    ) : null}
                    {r.relatedTopicPublicId ? (
                      <span className="ml-2 font-mono text-[10px] text-neutral-500">
                        {`topic:${r.relatedTopicPublicId}`}
                      </span>
                    ) : null}
                    {r.relatedMerchantPublicId ? (
                      <span className="ml-2 font-mono text-[10px] text-neutral-500">
                        {`merchant:${r.relatedMerchantPublicId}`}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-neutral-600 dark:text-neutral-400">
                    {`${r.reporterDisplayName}：${r.reason}`}
                  </div>
                </div>
                {r.status === "pending" ||
                r.status === "under_review" ||
                r.status === "needs_info" ? (
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    {r.status === "pending" ? (
                      <button
                        type="button"
                        onClick={() => void handleProgressAction(r.publicId, "under_review")}
                        className="rounded border border-sky-300 px-2 py-0.5 text-sky-700"
                      >
                        受理核查
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void handleProgressAction(r.publicId, "needs_info")}
                      className="rounded border border-amber-300 px-2 py-0.5 text-amber-700"
                    >
                      要求补证
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleResolve(r.publicId, "resolved")}
                      className="rounded border border-emerald-300 px-2 py-0.5 text-emerald-700"
                    >
                      采纳处置
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleResolve(r.publicId, "dismissed")}
                      className="rounded border border-neutral-300 px-2 py-0.5 text-neutral-600"
                    >
                      驳回
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">{`不可篡改 Moderation Log（最近 ${logs.length} 条）`}</h2>
        {logs.length === 0 ? (
          <p className="text-neutral-500">暂无治理审计日志。</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800">
                  <th className="py-1.5 pr-3">时间</th>
                  <th className="py-1.5 pr-3">操作人</th>
                  <th className="py-1.5 pr-3">动作</th>
                  <th className="py-1.5 pr-3">对象</th>
                  <th className="py-1.5">原因</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {logs.map((log) => (
                  <tr key={log.publicId}>
                    <td className="py-1.5 pr-3">
                      {log.createdAt.slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="py-1.5 pr-3">{`${log.actorRole}(${log.actorDisplayName})`}</td>
                    <td className="py-1.5 pr-3 font-mono">{log.action}</td>
                    <td className="py-1.5 pr-3 font-mono">{`${log.targetType}:${log.targetPublicId}`}</td>
                    <td className="py-1.5">{log.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
