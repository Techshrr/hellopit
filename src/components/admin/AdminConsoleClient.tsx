"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type {
  EmailAllowlistAuditItem,
  EmailAllowlistRule,
  InviteCodeItem,
  RegistrationMode,
} from "@/modules/identity";
import type {
  AdminJurisdictionPolicyView,
  AdminPrivacyRequestView,
  PrivacyRequestStatus,
  PublishedLegalDocumentView,
} from "@/modules/legal";
import type { TradeReviewPublicView } from "@/modules/marketplace";
import type {
  MerchantApplicationView,
  MerchantVerificationDecision,
} from "@/modules/merchant";
import type {
  AdminEditableConfigItem,
  AdminModeratorBindingItem,
  PublicModerationLogItem,
  PublicReportItem,
} from "@/modules/moderation";
import type { AdminNodeRecord, AdminTabRecord } from "@/modules/taxonomy";
import { AdminV2GovernancePanels } from "./AdminV2GovernancePanels";

export interface AdminConsoleClientProps {
  initialTabs: AdminTabRecord[];
  initialNodes: AdminNodeRecord[];
  initialModeratorBindings: AdminModeratorBindingItem[];
  initialRegistrationMode: RegistrationMode;
  initialInviteCodes: InviteCodeItem[];
  initialConfigs: AdminEditableConfigItem[];
  initialEmailAllowlist?: {
    entries: EmailAllowlistRule[];
    audits: EmailAllowlistAuditItem[];
  };
  initialJurisdictionPolicies?: AdminJurisdictionPolicyView[];
  initialPrivacyRequests?: AdminPrivacyRequestView[];
  initialMerchantApplications?: MerchantApplicationView[];
  initialReauthenticated?: boolean;
  initialLegalDocuments?: PublishedLegalDocumentView[];
  initialReports?: PublicReportItem[];
  initialReviews?: TradeReviewPublicView[];
  initialModerationLogs?: PublicModerationLogItem[];
}

export function AdminConsoleClient({
  initialTabs,
  initialNodes,
  initialModeratorBindings,
  initialRegistrationMode,
  initialInviteCodes,
  initialConfigs,
  initialEmailAllowlist,
  initialJurisdictionPolicies,
  initialPrivacyRequests,
  initialMerchantApplications,
  initialReauthenticated = false,
  initialLegalDocuments = [],
  initialReports = [],
  initialReviews = [],
  initialModerationLogs = [],
}: AdminConsoleClientProps) {
  const router = useRouter();
  const [tabs, setTabs] = useState(initialTabs);
  const [nodes, setNodes] = useState(initialNodes);
  const [bindings, setBindings] = useState(initialModeratorBindings);
  const [regMode, setRegMode] = useState<RegistrationMode>(initialRegistrationMode);
  const [invites, setInvites] = useState(initialInviteCodes);
  const [configs, setConfigs] = useState(initialConfigs);
  const [allowlistEntries, setAllowlistEntries] = useState<EmailAllowlistRule[]>(
    initialEmailAllowlist?.entries ?? []
  );
  const [allowlistAudits, setAllowlistAudits] = useState<EmailAllowlistAuditItem[]>(
    initialEmailAllowlist?.audits ?? []
  );
  const [allowlistDomainInput, setAllowlistDomainInput] = useState("");
  const [allowlistBatchInput, setAllowlistBatchInput] = useState("");
  const [allowlistBatchMode, setAllowlistBatchMode] = useState(false);
  const [allowlistSearchQuery, setAllowlistSearchQuery] = useState("");
  const [allowlistStatusFilter, setAllowlistStatusFilter] = useState<"all" | "enabled" | "disabled">("all");
  const [allowlistSubdomains, setAllowlistSubdomains] = useState(false);
  const [allowlistNote, setAllowlistNote] = useState("");
  const [allowlistReason, setAllowlistReason] = useState("");

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Tab 创建表单
  const [tabSlug, setTabSlug] = useState("");
  const [tabName, setTabName] = useState("");
  const [tabOrder, setTabOrder] = useState("10");

  // Node 创建表单
  const [nodeTabSlug, setNodeTabSlug] = useState(initialTabs[0]?.slug ?? "");
  const [nodeSlug, setNodeSlug] = useState("");
  const [nodeName, setNodeName] = useState("");
  const [nodeTrade, setNodeTrade] = useState(false);

  // Moderator 分配
  const [modTarget, setModTarget] = useState("");
  const [modScope, setModScope] = useState<"node" | "global">("node");
  const [modNodeSlug, setModNodeSlug] = useState(initialNodes[0]?.slug ?? "");
  const [modReason, setModReason] = useState("");

  // TL 手动调整与解除
  const [tlTarget, setTlTarget] = useState("");
  const [tlLevel, setTlLevel] = useState("3");
  const [tlReason, setTlReason] = useState("");
  const [tlLookupResult, setTlLookupResult] = useState<string | null>(null);

  // 邀请码创建
  const [inviteNote, setInviteNote] = useState("");
  const [inviteExpiresHours, setInviteExpiresHours] = useState("72");
  const [latestCreatedCode, setLatestCreatedCode] = useState<string | null>(null);

  // 永久封禁
  const [banTarget, setBanTarget] = useState("");
  const [banReason, setBanReason] = useState("");

  // 配置更新
  const [selectedConfigKey, setSelectedConfigKey] = useState(
    initialConfigs[0]?.key ?? "engagement.trust_level_policy"
  );
  const [configJsonText, setConfigJsonText] = useState(
    JSON.stringify(initialConfigs[0]?.value ?? null, null, 2)
  );
  const [configReason, setConfigReason] = useState("");

  // 地区准入开关（V2-T05）
  const [jurisdictionList, setJurisdictionList] = useState<AdminJurisdictionPolicyView[]>(
    initialJurisdictionPolicies ?? []
  );
  const [jurCountryCode, setJurCountryCode] = useState("");
  const [jurIndividual, setJurIndividual] = useState(true);
  const [jurBusiness, setJurBusiness] = useState(true);
  const [jurTrade, setJurTrade] = useState(true);
  const [jurMinAge, setJurMinAge] = useState("");
  const [jurSlaDays, setJurSlaDays] = useState("");
  const [jurNotes, setJurNotes] = useState("");
  const [jurReason, setJurReason] = useState("");

  // 隐私请求队列处理（V2-T06）
  const [privacyList, setPrivacyList] = useState<AdminPrivacyRequestView[]>(
    initialPrivacyRequests ?? []
  );
  const [privacyActionTarget, setPrivacyActionTarget] = useState("");
  const [privacyActionStatus, setPrivacyActionStatus] =
    useState<PrivacyRequestStatus>("completed");
  const [privacyResolutionSummary, setPrivacyResolutionSummary] = useState("");
  const [privacyInternalNotes, setPrivacyInternalNotes] = useState("");
  const [privacyReason, setPrivacyReason] = useState("");

  // 商家认证审核队列（V2-T10）
  const [merchantAppList, setMerchantAppList] = useState<MerchantApplicationView[]>(
    initialMerchantApplications ?? []
  );
  const [appTargetId, setAppTargetId] = useState("");
  const [appDecision, setAppDecision] =
    useState<MerchantVerificationDecision>("verified");
  const [appNotes, setAppNotes] = useState("");

  function clearFeedback() {
    setNotice(null);
    setError(null);
  }

  async function refreshInvitesAndMode() {
    const res = await fetch("/api/v1/admin/registration");
    if (res.ok) {
      const data = (await res.json()) as {
        mode: RegistrationMode;
        inviteCodes: InviteCodeItem[];
      };
      setRegMode(data.mode);
      setInvites(data.inviteCodes);
    }
  }

  async function handleCreateTab(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/taxonomy/tabs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: tabSlug,
          name: tabName,
          sortOrder: Number.parseInt(tabOrder, 10) || 0,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        tab?: AdminTabRecord;
        error?: { message?: string };
      };
      if (!res.ok || !data.tab) {
        setError(data.error?.message ?? "创建 Tab 失败");
        return;
      }
      setTabs((prev) => [...prev, data.tab!]);
      if (!nodeTabSlug) setNodeTabSlug(data.tab.slug);
      setTabSlug("");
      setTabName("");
      setNotice(`已创建 Tab "${data.tab.name}" (${data.tab.slug})`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleTabActive(tab: AdminTabRecord) {
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/admin/taxonomy/tabs/${encodeURIComponent(tab.slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !tab.isActive }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        tab?: AdminTabRecord;
        error?: { message?: string };
      };
      if (!res.ok || !data.tab) {
        setError(data.error?.message ?? "更新 Tab 失败");
        return;
      }
      setTabs((prev) => prev.map((t) => (t.slug === tab.slug ? data.tab! : t)));
      setNotice(`Tab "${data.tab.slug}" 已${data.tab.isActive ? "启用" : "停用"}`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateNode(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/taxonomy/nodes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tabSlug: nodeTabSlug,
          slug: nodeSlug,
          name: nodeName,
          isTradeEnabled: nodeTrade,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        node?: AdminNodeRecord;
        error?: { message?: string };
      };
      if (!res.ok || !data.node) {
        setError(data.error?.message ?? "创建 Node 失败");
        return;
      }
      setNodes((prev) => [...prev, data.node!]);
      if (!modNodeSlug) setModNodeSlug(data.node.slug);
      setNodeSlug("");
      setNodeName("");
      setNotice(`已创建 Node "${data.node.name}" (${data.node.slug})`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleNodeFlag(
    node: AdminNodeRecord,
    field: "isTradeEnabled" | "isActive"
  ) {
    clearFeedback();
    setBusy(true);
    try {
      const payload =
        field === "isTradeEnabled"
          ? { isTradeEnabled: !node.isTradeEnabled }
          : { isActive: !node.isActive };
      const res = await fetch(
        `/api/v1/admin/taxonomy/nodes/${encodeURIComponent(node.slug)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        node?: AdminNodeRecord;
        error?: { message?: string };
      };
      if (!res.ok || !data.node) {
        setError(data.error?.message ?? "更新 Node 失败");
        return;
      }
      setNodes((prev) => prev.map((n) => (n.slug === node.slug ? data.node! : n)));
      setNotice(`Node "${data.node.slug}" 配置已更新`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignModerator(revoke: boolean) {
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/moderators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetIdentifier: modTarget,
          scope: modScope,
          ...(modScope === "node" ? { nodeSlug: modNodeSlug } : {}),
          revoke,
          reason: modReason,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: { username: string; role: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "分配版主失败");
        return;
      }
      const listRes = await fetch("/api/v1/admin/moderators");
      if (listRes.ok) {
        const listData = (await listRes.json()) as { items: AdminModeratorBindingItem[] };
        setBindings(listData.items);
      }
      setNotice(
        `已完成 Moderator ${revoke ? "撤销" : "授予"}：@${data.result?.username ?? modTarget}（当前角色：${data.result?.role ?? ""}）`
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleLookupTrustLevel() {
    clearFeedback();
    if (!tlTarget.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/admin/accounts/${encodeURIComponent(tlTarget.trim())}/trust-level`
      );
      const data = (await res.json().catch(() => ({}))) as {
        username?: string;
        status?: string;
        overview?: {
          effectiveLevel: number;
          automaticLevel: number;
          manualOverride: boolean;
          manualReason: string | null;
        };
        error?: { message?: string };
      };
      if (!res.ok || !data.overview) {
        setError(data.error?.message ?? "查询账户 TL 状态失败");
        setTlLookupResult(null);
        return;
      }
      setTlLookupResult(
        `@${data.username} (${data.status})：有效 TL${data.overview.effectiveLevel} / 自动 TL${data.overview.automaticLevel} / 手动覆盖：${
          data.overview.manualOverride
            ? `开启（${data.overview.manualReason ?? ""}）`
            : "未开启"
        }`
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSetTlOverride(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/admin/accounts/${encodeURIComponent(tlTarget.trim())}/trust-level`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetLevel: Number.parseInt(tlLevel, 10),
            reason: tlReason,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        username?: string;
        overview?: { effectiveLevel: number; automaticLevel: number };
        error?: { message?: string };
      };
      if (!res.ok || !data.overview) {
        setError(data.error?.message ?? "手动设置 TL 失败");
        return;
      }
      setNotice(`已将 @${data.username} 手动覆盖为 TL${data.overview.effectiveLevel} 并记录审计日志`);
      await handleLookupTrustLevel();
    } finally {
      setBusy(false);
    }
  }

  async function handleClearTlOverride() {
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/admin/accounts/${encodeURIComponent(tlTarget.trim())}/trust-level`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: tlReason }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        username?: string;
        overview?: { effectiveLevel: number };
        error?: { message?: string };
      };
      if (!res.ok || !data.overview) {
        setError(data.error?.message ?? "解除 TL 覆盖失败");
        return;
      }
      setNotice(
        `已解除 @${data.username} 的手动 TL 覆盖（当前回归自动 TL${data.overview.effectiveLevel}），已记录审计日志`
      );
      await handleLookupTrustLevel();
    } finally {
      setBusy(false);
    }
  }

  async function handleSwitchRegistrationMode(nextMode: RegistrationMode) {
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/registration", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: nextMode,
          reason: `后台切换注册模式为 ${nextMode}`,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        mode?: RegistrationMode;
        error?: { message?: string };
      };
      if (!res.ok || !data.mode) {
        setError(data.error?.message ?? "切换注册模式失败");
        return;
      }
      setRegMode(data.mode);
      setNotice(
        `注册模式已切换为：${data.mode === "invite_only" ? "仅限一次性邀请码" : "开放注册"}`
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateInvite(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const hours = Number.parseFloat(inviteExpiresHours);
      const res = await fetch("/api/v1/admin/registration/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          note: inviteNote,
          expiresInHours: Number.isFinite(hours) && hours > 0 ? hours : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        invite?: { code: string; publicId: string };
        error?: { message?: string };
      };
      if (!res.ok || !data.invite) {
        setError(data.error?.message ?? "生成邀请码失败");
        return;
      }
      setLatestCreatedCode(data.invite.code);
      setInviteNote("");
      await refreshInvitesAndMode();
      setNotice(`已生成一次性邀请码，请及时复制保存（明文仅展示一次）`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeInvite(publicId: string) {
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/admin/registration/invites/${encodeURIComponent(publicId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setError(data.error?.message ?? "作废邀请码失败");
        return;
      }
      await refreshInvitesAndMode();
      setNotice(`邀请码 ${publicId} 已作废`);
    } finally {
      setBusy(false);
    }
  }

  async function handlePermanentBan(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/admin/accounts/${encodeURIComponent(banTarget.trim())}/ban`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: banReason }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        accountPublicId?: string;
        revokedSessions?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "执行永久封禁失败");
        return;
      }
      setNotice(
        `已永久封禁账号 ${data.accountPublicId}，并即时清除 ${data.revokedSessions ?? 0} 个活跃会话`
      );
      setBanTarget("");
      setBanReason("");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    let parsedValue: unknown;
    try {
      parsedValue = JSON.parse(configJsonText);
    } catch {
      setError("配置内容必须是合法 JSON");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/v1/admin/configs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: selectedConfigKey,
          value: parsedValue,
          reason: configReason,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        config?: AdminEditableConfigItem;
        error?: { message?: string };
      };
      if (!res.ok || !data.config) {
        setError(data.error?.message ?? "更新配置失败");
        return;
      }
      setConfigs((prev) =>
        prev.map((c) => (c.key === data.config!.key ? data.config! : c))
      );
      setNotice(`系统配置 "${data.config.key}" 已更新并写入审计日志`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 text-xs">
      <nav
        aria-label="Admin 治理模块导航"
        className="flex flex-wrap gap-2 rounded border border-neutral-200 bg-neutral-50/70 p-2.5 text-[11px] dark:border-neutral-800 dark:bg-neutral-950/50"
      >
        <a href="#admin-reauth" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">密码重验证</a>
        <a href="#admin-merchant-applications" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">商家认证审核</a>
        <a href="#admin-merchant-governance" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">商家状态与失联恢复</a>
        <a href="#admin-email-allowlist" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">邮箱域名白名单</a>
        <a href="#admin-jurisdictions" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">地区准入开关</a>
        <a href="#admin-legal-documents" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">法律政策版本</a>
        <a href="#admin-privacy-requests" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">隐私权利请求</a>
        <a href="#admin-trade-governance" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">交易举报与评价治理</a>
        <a href="#admin-audit-logs" className="rounded border border-neutral-300 bg-white px-2 py-0.5 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900">不可篡改审计日志</a>
      </nav>
      {error ? (
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}
      {notice ? (
        <div
          role="status"
          className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          {notice}
        </div>
      ) : null}

      {/* 1. Tab 与 Node 编排 */}
      <section className="space-y-3 border-b border-neutral-200 pb-5 dark:border-neutral-800">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          1. Tab 与 Node 内容架构编排
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <form onSubmit={handleCreateTab} className="space-y-2 rounded border border-neutral-200 p-3 dark:border-neutral-800">
            <div className="font-medium text-neutral-800 dark:text-neutral-200">新建 Tab</div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="slug (如 tech)"
                value={tabSlug}
                onChange={(e) => setTabSlug(e.target.value)}
                className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              />
              <input
                type="text"
                required
                placeholder="显示名称"
                value={tabName}
                onChange={(e) => setTabName(e.target.value)}
                className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              />
              <input
                type="number"
                placeholder="排序"
                value={tabOrder}
                onChange={(e) => setTabOrder(e.target.value)}
                className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
            >
              创建 Tab
            </button>
          </form>

          <form onSubmit={handleCreateNode} className="space-y-2 rounded border border-neutral-200 p-3 dark:border-neutral-800">
            <div className="font-medium text-neutral-800 dark:text-neutral-200">新建 Node</div>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={nodeTabSlug}
                onChange={(e) => setNodeTabSlug(e.target.value)}
                className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              >
                {tabs.map((t) => (
                  <option key={t.slug} value={t.slug}>
                    {t.name} ({t.slug})
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="slug"
                value={nodeSlug}
                onChange={(e) => setNodeSlug(e.target.value)}
                className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              />
              <input
                type="text"
                required
                placeholder="Node 名称"
                value={nodeName}
                onChange={(e) => setNodeName(e.target.value)}
                className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
              />
            </div>
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={nodeTrade}
                  onChange={(e) => setNodeTrade(e.target.checked)}
                />
                <span>启用 Trade Topic 交易属性</span>
              </label>
              <button
                type="submit"
                disabled={busy || !nodeTabSlug}
                className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
              >
                创建 Node
              </button>
            </div>
          </form>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <div className="font-medium text-neutral-700 dark:text-neutral-300">全部 Tab ({tabs.length})</div>
            <ul className="divide-y divide-neutral-100 rounded border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
              {tabs.map((tab) => (
                <li key={tab.slug} className="flex items-center justify-between px-2.5 py-1.5">
                  <span>
                    <span className="font-mono">{tab.slug}</span> · {tab.name}（排序 {tab.sortOrder}）
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleTabActive(tab)}
                    className="rounded border border-neutral-200 px-2 py-0.5 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
                  >
                    {tab.isActive ? "停用" : "启用"}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-1">
            <div className="font-medium text-neutral-700 dark:text-neutral-300">全部 Node ({nodes.length})</div>
            <ul className="max-h-52 divide-y divide-neutral-100 overflow-y-auto rounded border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
              {nodes.map((node) => (
                <li key={node.slug} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <span className="truncate">
                    <span className="font-mono">{node.slug}</span> · {node.name} [{node.tabSlug}]
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleNodeFlag(node, "isTradeEnabled")}
                      className={`rounded border px-1.5 py-0.5 ${
                        node.isTradeEnabled
                          ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                          : "border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
                      }`}
                    >
                      {node.isTradeEnabled ? "交易开" : "交易关"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleNodeFlag(node, "isActive")}
                      className="rounded border border-neutral-200 px-1.5 py-0.5 dark:border-neutral-700"
                    >
                      {node.isActive ? "启用中" : "已停用"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 2. Moderator 授权管理 */}
      <section className="space-y-3 border-b border-neutral-200 pb-5 dark:border-neutral-800">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          2. 全站 / 指定 Node Moderator 委任与撤销
        </h2>
        <div className="grid gap-2 sm:grid-cols-4">
          <input
            type="text"
            placeholder="用户名或 PublicID"
            value={modTarget}
            onChange={(e) => setModTarget(e.target.value)}
            className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <select
            value={modScope}
            onChange={(e) => setModScope(e.target.value === "global" ? "global" : "node")}
            className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          >
            <option value="node">指定 Node 范围</option>
            <option value="global">全站 Moderator</option>
          </select>
          {modScope === "node" ? (
            <select
              value={modNodeSlug}
              onChange={(e) => setModNodeSlug(e.target.value)}
              className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
            >
              {nodes.map((n) => (
                <option key={n.slug} value={n.slug}>
                  {n.name} ({n.slug})
                </option>
              ))}
            </select>
          ) : (
            <div className="flex items-center px-2 text-neutral-500">全站节点生效</div>
          )}
          <input
            type="text"
            placeholder="审计原因（必填）"
            value={modReason}
            onChange={(e) => setModReason(e.target.value)}
            className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleAssignModerator(false)}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          >
            授予 Moderator 权限
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleAssignModerator(true)}
            className="rounded border border-red-300 px-3 py-1 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300"
          >
            撤销 Moderator 权限
          </button>
        </div>
        {bindings.length > 0 ? (
          <ul className="divide-y divide-neutral-100 rounded border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {bindings.map((b) => (
              <li key={`${b.accountPublicId}-${b.nodeSlug}`} className="flex justify-between px-2.5 py-1.5">
                <span>
                  @{b.username ?? b.accountPublicId} ({b.accountPublicId}) →{" "}
                  <span className="font-mono">{b.nodeSlug}</span> ({b.nodeName})
                </span>
                <span className="text-neutral-400">{b.createdAt.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* 3. Trust Level 手动赋权与解除 */}
      <section className="space-y-3 border-b border-neutral-200 pb-5 dark:border-neutral-800">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          3. Trust Level 手动调整（覆盖保护）与显式解除
        </h2>
        <form onSubmit={handleSetTlOverride} className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-4">
            <input
              type="text"
              required
              placeholder="用户名或 PublicID"
              value={tlTarget}
              onChange={(e) => setTlTarget(e.target.value)}
              className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
            />
            <select
              value={tlLevel}
              onChange={(e) => setTlLevel(e.target.value)}
              className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
            >
              {[0, 1, 2, 3, 4, 5, 6, 7].map((lvl) => (
                <option key={lvl} value={String(lvl)}>
                  手动覆盖至 TL{lvl}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="调整/解除审计原因"
              value={tlReason}
              onChange={(e) => setTlReason(e.target.value)}
              className="rounded border border-neutral-300 px-2 py-1 sm:col-span-2 dark:border-neutral-700 dark:bg-neutral-800"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleLookupTrustLevel}
              className="rounded border border-neutral-300 px-3 py-1 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              查询当前状态
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
            >
              设置手动覆盖
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleClearTlOverride}
              className="rounded border border-amber-300 px-3 py-1 font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-800 dark:text-amber-300"
            >
              解除覆盖（恢复自动评估）
            </button>
          </div>
          {tlLookupResult ? (
            <div className="rounded bg-neutral-50 px-2.5 py-1.5 text-neutral-700 dark:bg-neutral-800/70 dark:text-neutral-200">
              {tlLookupResult}
            </div>
          ) : null}
        </form>
      </section>

      {/* 4. 注册模式开关与一次性邀请码 */}
      <section className="space-y-3 border-b border-neutral-200 pb-5 dark:border-neutral-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            4. 注册准入开关与一次性邀请码管理
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-neutral-500">
              当前模式：
              <strong className="text-neutral-900 dark:text-neutral-100">
                {regMode === "invite_only" ? "仅限邀请码注册" : "开放注册"}
              </strong>
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                handleSwitchRegistrationMode(regMode === "invite_only" ? "open" : "invite_only")
              }
              className="rounded border border-neutral-300 px-2.5 py-1 font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              切换为{regMode === "invite_only" ? "开放注册" : "仅邀请码注册"}
            </button>
          </div>
        </div>

        <form onSubmit={handleCreateInvite} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="邀请码备注（可选）"
            value={inviteNote}
            onChange={(e) => setInviteNote(e.target.value)}
            className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <input
            type="number"
            min="1"
            placeholder="有效小时数"
            value={inviteExpiresHours}
            onChange={(e) => setInviteExpiresHours(e.target.value)}
            className="w-28 rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          >
            生成一次性邀请码
          </button>
        </form>

        {latestCreatedCode ? (
          <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 font-mono text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            新生成邀请码（请立即复制，刷新后不可再查看明文）：{latestCreatedCode}
          </div>
        ) : null}

        <ul className="max-h-48 divide-y divide-neutral-100 overflow-y-auto rounded border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {invites.map((inv) => (
            <li key={inv.publicId} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
              <span>
                <span className="font-mono">{inv.codePreview}</span> · [{inv.status}]
                {inv.note ? ` · ${inv.note}` : ""}
                {inv.usedByUsername ? ` · 使用者 @${inv.usedByUsername}` : ""}
              </span>
              {inv.status === "unused" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRevokeInvite(inv.publicId)}
                  className="rounded border border-red-200 px-2 py-0.5 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                >
                  作废
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {/* 5. 永久封禁与系统配置 */}
      <section className="grid gap-6 md:grid-cols-2">
        <form onSubmit={handlePermanentBan} className="space-y-2 rounded border border-red-200 p-3 dark:border-red-900/60">
          <h2 className="text-sm font-semibold text-red-700 dark:text-red-300">
            5A. 永久封禁账号（即时吊销全部会话）
          </h2>
          <input
            type="text"
            required
            placeholder="目标用户名或 PublicID"
            value={banTarget}
            onChange={(e) => setBanTarget(e.target.value)}
            className="w-full rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <input
            type="text"
            required
            placeholder="永久封禁依据与原因（必填，记入审计日志）"
            value={banReason}
            onChange={(e) => setBanReason(e.target.value)}
            className="w-full rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-red-600 px-3 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            确认永久封禁
          </button>
        </form>

        <form onSubmit={handleSaveConfig} className="space-y-2 rounded border border-neutral-200 p-3 dark:border-neutral-800">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            5B. 系统可配置策略参数
          </h2>
          <select
            value={selectedConfigKey}
            onChange={(e) => {
              const nextKey = e.target.value;
              setSelectedConfigKey(nextKey as typeof selectedConfigKey);
              const found = configs.find((c) => c.key === nextKey);
              setConfigJsonText(JSON.stringify(found?.value ?? null, null, 2));
            }}
            className="w-full rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          >
            {configs.map((c) => (
              <option key={c.key} value={c.key}>
                {c.key} — {c.description}
              </option>
            ))}
          </select>
          <textarea
            rows={4}
            value={configJsonText}
            onChange={(e) => setConfigJsonText(e.target.value)}
            className="w-full rounded border border-neutral-300 px-2 py-1 font-mono text-[11px] dark:border-neutral-700 dark:bg-neutral-800"
          />
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="修改备注（可选）"
              value={configReason}
              onChange={(e) => setConfigReason(e.target.value)}
              className="flex-1 rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
            >
              保存配置
            </button>
          </div>
        </form>
      </section>

      <section
        id="admin-email-allowlist"
        className="space-y-3 rounded border border-neutral-200 p-3 dark:border-neutral-800"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              6. 中央邮箱域名白名单管理（Default Deny）
            </h2>
            <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              EMPTY_ALLOWLIST → DENY；新增或删除域名均要求完成高敏密码重验证并即时生效，禁止删空全站最后一条启用域名。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAllowlistBatchMode((v) => !v)}
            className="rounded border border-neutral-300 px-2.5 py-1 text-[11px] font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            {allowlistBatchMode ? "切换单条添加" : "切换批量添加"}
          </button>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            clearFeedback();
            setBusy(true);
            try {
              const domainsPayload = allowlistBatchMode
                ? allowlistBatchInput
                    .split(/[\r\n,;\s]+/)
                    .map((s) => s.trim())
                    .filter(Boolean)
                : null;
              const res = await fetch("/api/v1/admin/email-allowlist", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(
                  domainsPayload
                    ? {
                        domains: domainsPayload,
                        allowSubdomains: allowlistSubdomains,
                        note: allowlistNote,
                        reason: allowlistReason,
                      }
                    : {
                        domain: allowlistDomainInput,
                        allowSubdomains: allowlistSubdomains,
                        note: allowlistNote,
                        reason: allowlistReason,
                      }
                ),
              });
              const data = (await res.json().catch(() => ({}))) as {
                entry?: EmailAllowlistRule;
                entries?: EmailAllowlistRule[];
                skippedCount?: number;
                error?: { message?: string };
              };
              if (!res.ok || (!data.entry && !data.entries)) {
                setError(data.error?.message ?? "添加白名单域名失败（若提示重验证，请先完成上方密码重验证）");
                return;
              }
              const qs = new URLSearchParams({
                status: allowlistStatusFilter,
                ...(allowlistSearchQuery.trim() ? { q: allowlistSearchQuery.trim() } : {}),
              });
              const listRes = await fetch(`/api/v1/admin/email-allowlist?${qs.toString()}`);
              if (listRes.ok) {
                const listData = (await listRes.json()) as {
                  entries: EmailAllowlistRule[];
                  audits: EmailAllowlistAuditItem[];
                };
                setAllowlistEntries(listData.entries);
                setAllowlistAudits(listData.audits);
              }
              setAllowlistDomainInput("");
              setAllowlistBatchInput("");
              setAllowlistNote("");
              setAllowlistReason("");
              setNotice(
                data.entries
                  ? `已批量启用 ${data.entries.length} 个域名${data.skippedCount ? `（去重跳过 ${data.skippedCount} 条）` : ""}`
                  : `已启用允许域名：${data.entry!.normalizedDomain}`
              );
              router.refresh();
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          {allowlistBatchMode ? (
            <textarea
              rows={3}
              required
              placeholder="批量输入多个允许域名（每行或逗号分隔，最多 100 条），例如：&#10;example.com&#10;corp.example.org"
              value={allowlistBatchInput}
              onChange={(e) => setAllowlistBatchInput(e.target.value)}
              className="rounded border border-neutral-300 px-2 py-1 font-mono sm:col-span-2 dark:border-neutral-700 dark:bg-neutral-800"
            />
          ) : (
            <input
              type="text"
              required
              placeholder="允许域名（例如 example.com）"
              value={allowlistDomainInput}
              onChange={(e) => setAllowlistDomainInput(e.target.value)}
              className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
            />
          )}
          <input
            type="text"
            required
            placeholder="审批/变更理由（必填，写不可篡改审计）"
            value={allowlistReason}
            onChange={(e) => setAllowlistReason(e.target.value)}
            className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <input
            type="text"
            placeholder="备注（可选）"
            value={allowlistNote}
            onChange={(e) => setAllowlistNote(e.target.value)}
            className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700 dark:bg-neutral-800"
          />
          <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300">
            <input
              type="checkbox"
              checked={allowlistSubdomains}
              onChange={(e) => setAllowlistSubdomains(e.target.checked)}
            />
            显式允许子域名（默认关闭）
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 sm:col-span-2 dark:bg-neutral-100 dark:text-neutral-900"
          >
            {allowlistBatchMode ? "批量新增 / 启用允许域名" : "新增 / 启用允许域名"}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-2 dark:border-neutral-800">
          <input
            type="search"
            placeholder="按域名检索..."
            value={allowlistSearchQuery}
            onChange={(e) => setAllowlistSearchQuery(e.target.value)}
            className="rounded border border-neutral-300 px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-800"
          />
          <select
            aria-label="白名单状态筛选"
            value={allowlistStatusFilter}
            onChange={(e) =>
              setAllowlistStatusFilter(e.target.value as "all" | "enabled" | "disabled")
            }
            className="rounded border border-neutral-300 bg-white px-2 py-1 text-xs dark:border-neutral-700 dark:bg-neutral-800"
          >
            <option value="all">全部状态</option>
            <option value="enabled">仅已启用</option>
            <option value="disabled">仅已移出</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const qs = new URLSearchParams({
                  status: allowlistStatusFilter,
                  ...(allowlistSearchQuery.trim() ? { q: allowlistSearchQuery.trim() } : {}),
                });
                const listRes = await fetch(`/api/v1/admin/email-allowlist?${qs.toString()}`);
                if (listRes.ok) {
                  const listData = (await listRes.json()) as {
                    entries: EmailAllowlistRule[];
                    audits: EmailAllowlistAuditItem[];
                  };
                  setAllowlistEntries(listData.entries);
                  setAllowlistAudits(listData.audits);
                }
              } finally {
                setBusy(false);
              }
            }}
            className="rounded border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            搜索 / 刷新
          </button>
        </div>

        <div className="space-y-1">
          {allowlistEntries.length === 0 ? (
            <p className="text-neutral-500">当前无匹配的邮箱域名记录（若全站无启用记录则处于 EMPTY_ALLOWLIST → DENY 保护态）。</p>
          ) : (
            allowlistEntries.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-2 py-1.5 dark:border-neutral-800"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-medium">{item.normalizedDomain}</span>
                  <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] dark:bg-neutral-800">
                    {item.isEnabled ? "已启用" : "已禁用"}
                  </span>
                  {item.allowSubdomains ? (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                      含子域名
                    </span>
                  ) : null}
                  <span className="text-[10px] text-neutral-500">
                    操作人：{item.createdByUsername ?? "系统/CLI"} · 更新于 {item.updatedAt.slice(0, 16).replace("T", " ")} UTC
                  </span>
                </div>
                {item.isEnabled ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      clearFeedback();
                      setBusy(true);
                      try {
                        const res = await fetch(
                          `/api/v1/admin/email-allowlist/${encodeURIComponent(item.normalizedDomain)}`,
                          {
                            method: "DELETE",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              reason: allowlistReason.trim() || "管理员从后台移出允许域名",
                            }),
                          }
                        );
                        const data = (await res.json().catch(() => ({}))) as {
                          error?: { message?: string };
                        };
                        if (!res.ok) {
                          setError(data.error?.message ?? "移出白名单域名失败");
                          return;
                        }
                        const listRes = await fetch("/api/v1/admin/email-allowlist");
                        if (listRes.ok) {
                          const listData = (await listRes.json()) as {
                            entries: EmailAllowlistRule[];
                            audits: EmailAllowlistAuditItem[];
                          };
                          setAllowlistEntries(listData.entries);
                          setAllowlistAudits(listData.audits);
                        }
                        setNotice(`已移出允许域名（已有该域未验证及队列邮件将被拦截）：${item.normalizedDomain}`);
                        router.refresh();
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded border border-red-300 px-2 py-0.5 text-[11px] text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300"
                  >
                    移出
                  </button>
                ) : null}
              </div>
            ))
          )}
        </div>

        {allowlistAudits.length > 0 ? (
          <div className="space-y-1 border-t border-neutral-100 pt-2 text-[11px] text-neutral-500 dark:border-neutral-800">
            <div className="font-medium text-neutral-700 dark:text-neutral-300">最近修改记录：</div>
            {allowlistAudits.slice(0, 5).map((a) => (
              <div key={a.publicId}>
                {a.createdAt.slice(0, 16).replace("T", " ")} UTC · {a.action} ·{" "}
                <span className="font-mono">{a.normalizedDomain}</span> · {a.actorLabel}（{a.reason}）
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* 地区准入开关（V2-T05） */}
      <section
        id="admin-jurisdictions"
        className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div>
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            地区准入与合规开关（Jurisdiction Feature Gate）
          </h2>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            未配置的 ISO 3166-1 国家/地区默认拒绝商家入驻；请求 IP 仅作风控参考，绝不替代声明地校验。
          </p>
        </div>

        <form
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            clearFeedback();
            setBusy(true);
            try {
              const res = await fetch("/api/v1/admin/jurisdictions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  countryCode: jurCountryCode.trim().toUpperCase(),
                  individualMerchantEnabled: jurIndividual,
                  businessMerchantEnabled: jurBusiness,
                  tradeEnabled: jurTrade,
                  minimumAge: jurMinAge.trim() ? Number(jurMinAge.trim()) : null,
                  privacyRequestSlaDays: jurSlaDays.trim() ? Number(jurSlaDays.trim()) : null,
                  notes: jurNotes.trim(),
                  reason: jurReason.trim(),
                }),
              });
              const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                policy?: AdminJurisdictionPolicyView;
                error?: { message?: string };
              };
              if (!res.ok || !data.ok) {
                setError(data.error?.message ?? "保存地区准入策略失败");
                return;
              }
              const listRes = await fetch("/api/v1/admin/jurisdictions");
              if (listRes.ok) {
                const listData = (await listRes.json()) as {
                  policies: AdminJurisdictionPolicyView[];
                };
                setJurisdictionList(listData.policies);
              }
              setNotice(`已保存地区准入配置：${data.policy?.countryCode ?? jurCountryCode}`);
              router.refresh();
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          <input
            type="text"
            maxLength={2}
            required
            placeholder="ISO 2位代码 (如 SG / JP / US)"
            value={jurCountryCode}
            onChange={(e) => setJurCountryCode(e.target.value.toUpperCase())}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 uppercase dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="number"
            min={13}
            max={120}
            placeholder="最低年龄门槛（可留空）"
            value={jurMinAge}
            onChange={(e) => setJurMinAge(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="number"
            min={1}
            max={365}
            placeholder="隐私 SLA 天数（可留空）"
            value={jurSlaDays}
            onChange={(e) => setJurSlaDays(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={jurIndividual}
                onChange={(e) => setJurIndividual(e.target.checked)}
              />
              允许个人商家
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={jurBusiness}
                onChange={(e) => setJurBusiness(e.target.checked)}
              />
              允许企业商家
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={jurTrade}
                onChange={(e) => setJurTrade(e.target.checked)}
              />
              允许交易功能
            </label>
          </div>
          <input
            type="text"
            placeholder="内部合规备注（不对外展示）"
            value={jurNotes}
            onChange={(e) => setJurNotes(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            required
            placeholder="操作审计理由（必填）"
            value={jurReason}
            onChange={(e) => setJurReason(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
          >
            保存地区策略
          </button>
        </form>

        {jurisdictionList.length === 0 ? (
          <p className="text-[11px] text-neutral-500">
            暂未配置任何开放国家/地区，所有国家默认拒绝商家入驻。
          </p>
        ) : (
          <div className="space-y-1">
            {jurisdictionList.map((item) => (
              <div
                key={item.countryCode}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-2.5 py-1.5 text-[11px] dark:border-neutral-800"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">{item.countryCode}</span>
                  <span>个人商家：{item.individualMerchantEnabled ? "开" : "关"}</span>
                  <span>企业商家：{item.businessMerchantEnabled ? "开" : "关"}</span>
                  <span>交易：{item.tradeEnabled ? "开" : "关"}</span>
                  {item.minimumAge !== null ? <span>最小年龄：{item.minimumAge}</span> : null}
                  {item.privacyRequestSlaDays !== null ? (
                    <span>隐私 SLA：{item.privacyRequestSlaDays}天</span>
                  ) : null}
                </div>
                {item.notes ? <span className="text-neutral-400">{item.notes}</span> : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 隐私权利请求队列（V2-T06） */}
      <section
        id="admin-privacy-requests"
        className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div>
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            隐私权利请求处理队列（Privacy Requests）
          </h2>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            支持审批数据访问/删除请求及失白名单用户的 manual_compliance_delivery 人工交付留痕。
          </p>
        </div>

        <form
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            clearFeedback();
            setBusy(true);
            try {
              const target = privacyActionTarget.trim();
              if (!target) {
                setError("请输入需要处置的隐私请求单号 Public ID");
                return;
              }
              const res = await fetch(
                `/api/v1/admin/privacy-requests/${encodeURIComponent(target)}`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    status: privacyActionStatus,
                    resolutionSummary: privacyResolutionSummary.trim(),
                    internalNotes: privacyInternalNotes.trim(),
                    reason: privacyReason.trim(),
                  }),
                }
              );
              const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                error?: { message?: string };
              };
              if (!res.ok || !data.ok) {
                setError(data.error?.message ?? "更新隐私请求状态失败");
                return;
              }
              const listRes = await fetch("/api/v1/admin/privacy-requests");
              if (listRes.ok) {
                const listData = (await listRes.json()) as {
                  requests: AdminPrivacyRequestView[];
                };
                setPrivacyList(listData.requests);
              }
              setNotice(`已处置隐私请求 ${target} -> ${privacyActionStatus}`);
              router.refresh();
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          <input
            type="text"
            required
            placeholder="请求单号 Public ID"
            value={privacyActionTarget}
            onChange={(e) => setPrivacyActionTarget(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <select
            value={privacyActionStatus}
            onChange={(e) => setPrivacyActionStatus(e.target.value as PrivacyRequestStatus)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          >
            <option value="under_review">under_review（审核中）</option>
            <option value="in_progress">in_progress（处理中）</option>
            <option value="completed">completed（完成 / 执行删除）</option>
            <option value="rejected">rejected（驳回）</option>
          </select>
          <input
            type="text"
            required
            placeholder="审核操作审计理由（必填）"
            value={privacyReason}
            onChange={(e) => setPrivacyReason(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            placeholder="对申请人展示的结果摘要（不含内部备注）"
            value={privacyResolutionSummary}
            onChange={(e) => setPrivacyResolutionSummary(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 sm:col-span-2 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <input
            type="text"
            placeholder="内部合规备注（不对外导出）"
            value={privacyInternalNotes}
            onChange={(e) => setPrivacyInternalNotes(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 sm:w-fit dark:bg-neutral-100 dark:text-neutral-900"
          >
            提交隐私处置
          </button>
        </form>

        {privacyList.length === 0 ? (
          <p className="text-[11px] text-neutral-500">当前暂无待处置隐私请求。</p>
        ) : (
          <div className="space-y-1">
            {privacyList.map((item) => (
              <div
                key={item.publicId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-2.5 py-1.5 text-[11px] dark:border-neutral-800"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold">{item.publicId}</span>
                  <span>{item.requestType}</span>
                  <span className="rounded bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">
                    {item.status}
                  </span>
                  <span>{item.requesterEmailMasked}</span>
                  <span>{item.deliveryChannel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPrivacyActionTarget(item.publicId)}
                  className="text-neutral-600 hover:underline dark:text-neutral-300"
                >
                  选中处置
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 商家主体认证审核（V2-T10） */}
      <section
        id="admin-merchant-applications"
        className="space-y-3 rounded border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <div>
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            商家认证审核队列（Merchant Verification）
          </h2>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            核验通过仅更新商家经营态至 Verified，绝不自动提高操作成员 Trust Level。
          </p>
        </div>

        <form
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            clearFeedback();
            setBusy(true);
            try {
              const target = appTargetId.trim();
              if (!target) {
                setError("请输入认证申请编号");
                return;
              }
              const res = await fetch(
                `/api/v1/admin/merchant-applications/${encodeURIComponent(target)}/decision`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    decision: appDecision,
                    notes: appNotes.trim(),
                  }),
                }
              );
              const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                error?: { message?: string };
              };
              if (!res.ok || !data.ok) {
                setError(data.error?.message ?? "商家审核操作失败");
                return;
              }
              const listRes = await fetch("/api/v1/admin/merchant-applications");
              if (listRes.ok) {
                const listData = (await listRes.json()) as {
                  applications: MerchantApplicationView[];
                };
                setMerchantAppList(listData.applications);
              }
              setNotice(`已审核商家申请 ${target} -> ${appDecision}`);
              router.refresh();
            } finally {
              setBusy(false);
            }
          }}
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          <input
            type="text"
            required
            placeholder="申请单号 Public ID"
            value={appTargetId}
            onChange={(e) => setAppTargetId(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <select
            value={appDecision}
            onChange={(e) => setAppDecision(e.target.value as MerchantVerificationDecision)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          >
            <option value="under_review">under_review（标记审核中）</option>
            <option value="needs_information">needs_information（退回补件）</option>
            <option value="verified">verified（核验通过）</option>
            <option value="rejected">rejected（拒绝申请）</option>
          </select>
          <input
            type="text"
            required
            placeholder="审核决定及理由说明（必填）"
            value={appNotes}
            onChange={(e) => setAppNotes(e.target.value)}
            className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-neutral-900 px-3 py-1 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 sm:w-fit dark:bg-neutral-100 dark:text-neutral-900"
          >
            提交商家审核结论
          </button>
        </form>

        {merchantAppList.length === 0 ? (
          <p className="text-[11px] text-neutral-500">当前暂无商家认证申请记录。</p>
        ) : (
          <div className="space-y-1">
            {merchantAppList.map((app) => (
              <div
                key={app.publicId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-neutral-100 px-2.5 py-1.5 text-[11px] dark:border-neutral-800"
              >
                <span>
                  {app.publicId} · {app.merchantDisplayName} ({app.merchantType}) · 申请状态：
                  {app.status} · 经营态：{app.operatingStatus} · 敏件数：{app.evidenceCount}
                </span>
                <button
                  type="button"
                  onClick={() => setAppTargetId(app.publicId)}
                  className="text-neutral-600 hover:underline dark:text-neutral-300"
                >
                  选中审核
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <AdminV2GovernancePanels
        initialReauthenticated={initialReauthenticated}
        initialLegalDocuments={initialLegalDocuments}
        initialReports={initialReports}
        initialReviews={initialReviews}
        initialLogs={initialModerationLogs}
        busy={busy}
        setBusy={setBusy}
        setNotice={setNotice}
        setError={setError}
        clearFeedback={clearFeedback}
      />
    </div>
  );
}
