"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, type FormEvent } from "react";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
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
import type { TopicListItem } from "@/modules/discussion";
import type { AdminNodeRecord, AdminTabRecord } from "@/modules/taxonomy";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  Input,
  List,
  ListItem,
  NativeSelect,
  Textarea,
} from "@/components/ui";
import type { PublicSiteBranding, SiteBasicSettings } from "@/shared/branding/specs";
import {
  formatAccountRole,
  formatAllowlistAuditAction,
  formatDateTimeCn,
  formatInviteCodeStatus,
  formatMerchantApplicationStatus,
  formatMerchantOperatingStatus,
  formatMerchantType,
  formatPrivacyDeliveryChannel,
  formatPrivacyRequestStatus,
  formatPrivacyRequestType,
} from "@/shared/copy/labels";
import { AdminBrandingPanel } from "./AdminBrandingPanel";
import type { AdminSectionKey } from "./admin-sections";
import { AdminV2GovernancePanels } from "./AdminV2GovernancePanels";

export interface AdminConsoleClientProps {
  activeSection?: AdminSectionKey;
  initialBranding?: PublicSiteBranding | null;
  initialSiteSettings?: SiteBasicSettings | null;
  initialPinnedTopics?: TopicListItem[];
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
  activeSection = "overview",
  initialBranding = null,
  initialSiteSettings = null,
  initialPinnedTopics = [],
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
  const [merchantSearch, setMerchantSearch] = useState("");
  const [privacySearch, setPrivacySearch] = useState("");

  // 置顶帖子管理
  const [pinnedTopics, setPinnedTopics] = useState<TopicListItem[]>(initialPinnedTopics);
  const [pinTopicId, setPinTopicId] = useState("");
  const [pinScope, setPinScope] = useState<"global" | "node">("global");
  const [pinPriority, setPinPriority] = useState("10");
  const [pinExpiresHours, setPinExpiresHours] = useState("");
  const [pinReason, setPinReason] = useState("");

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

  const refreshPinnedTopics = useCallback(async () => {
    const listRes = await fetch("/api/v1/admin/pinned-topics", { cache: "no-store" });
    if (listRes.ok) {
      const listJson = (await listRes.json()) as { items?: TopicListItem[] };
      if (Array.isArray(listJson.items)) {
        setPinnedTopics(listJson.items);
      }
    }
  }, []);

  const refreshMerchantApplications = useCallback(async () => {
    const res = await fetch("/api/v1/admin/merchants/applications", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { items?: MerchantApplicationView[] };
      if (Array.isArray(json.items)) {
        setMerchantAppList(json.items);
      }
    }
  }, []);

  const handleAdminRealtimeEvent = useCallback(
    (evt: IncomingStreamEvent) => {
      if (evt.kind === "topic.pin_changed") {
        void refreshPinnedTopics();
        return;
      }
      if (evt.kind === "admin.queue_updated" && "payload" in evt) {
        const payload = evt.payload as Record<string, unknown>;
        if (payload.queue === "merchants") {
          void refreshMerchantApplications();
        }
        router.refresh();
      }
    },
    [refreshPinnedTopics, refreshMerchantApplications, router]
  );

  useRealtimeStream({
    url: "/api/v1/notifications/stream?includeAdmin=1",
    eventKinds: ["admin.queue_updated", "topic.pin_changed"],
    onEvent: handleAdminRealtimeEvent,
  });

  function clearFeedback() {
    setNotice(null);
    setError(null);
  }

  function isVisible(...sections: AdminSectionKey[]) {
    return sections.includes(activeSection);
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
        setError(data.error?.message ?? "创建频道失败");
        return;
      }
      setTabs((prev) => [...prev, data.tab!]);
      if (!nodeTabSlug) setNodeTabSlug(data.tab.slug);
      setTabSlug("");
      setTabName("");
      setNotice(`已创建频道「${data.tab.name}」(${data.tab.slug})`);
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
        setError(data.error?.message ?? "更新频道失败");
        return;
      }
      setTabs((prev) => prev.map((t) => (t.slug === tab.slug ? data.tab! : t)));
      setNotice(`频道「${data.tab.name}」已${data.tab.isActive ? "启用" : "停用"}`);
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
        setError(data.error?.message ?? "创建版块失败");
        return;
      }
      setNodes((prev) => [...prev, data.node!]);
      if (!modNodeSlug) setModNodeSlug(data.node.slug);
      setNodeSlug("");
      setNodeName("");
      setNotice(`已创建版块「${data.node.name}」(${data.node.slug})`);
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
        setError(data.error?.message ?? "更新版块失败");
        return;
      }
      setNodes((prev) => prev.map((n) => (n.slug === node.slug ? data.node! : n)));
      setNotice(`版块「${data.node.name}」配置已更新`);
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
        `已完成版主权限${revoke ? "撤销" : "授予"}：@${data.result?.username ?? modTarget}（当前角色：${formatAccountRole(data.result?.role ?? "")}）`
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
        setError(data.error?.message ?? "查询账户信任等级失败");
        setTlLookupResult(null);
        return;
      }
      setTlLookupResult(
        `@${data.username}（${data.status === "active" ? "正常" : data.status}）：有效等级 ${data.overview.effectiveLevel} 级 / 自动评估 ${data.overview.automaticLevel} 级 / 手动覆盖：${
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
        setError(data.error?.message ?? "手动设置信任等级失败");
        return;
      }
      setNotice(`已将 @${data.username} 手动覆盖为信任等级 ${data.overview.effectiveLevel} 级并记录审计日志`);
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
        setError(data.error?.message ?? "解除信任等级覆盖失败");
        return;
      }
      setNotice(
        `已解除 @${data.username} 的手动覆盖（当前回归自动评估 ${data.overview.effectiveLevel} 级），已记录审计日志`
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
      {error ? (
        <Alert variant="error" title="操作失败">
          {error}
        </Alert>
      ) : null}
      {notice ? (
        <Alert variant="success" title="操作已执行">
          {notice}
        </Alert>
      ) : null}

      {isVisible("settings") ? (
        <AdminBrandingPanel
          initialBranding={initialBranding}
          initialSettings={initialSiteSettings}
          onNotice={setNotice}
          onError={setError}
        />
      ) : null}

      {/* 1. Tab 与 Node 编排 */}
      {isVisible("community") ? (
      <Card id="admin-taxonomy">
        <CardHeader>
          <CardTitle>1. 分类与版块编排</CardTitle>
          <CardDescription>维护首页一级分类、社区版块及交易开放属性</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <form
              onSubmit={handleCreateTab}
              className="space-y-2.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] p-3"
            >
              <div className="font-medium text-[var(--hp-text-primary)]">新建一级分类</div>
              <div className="grid grid-cols-3 gap-2">
                <Input
                  size="sm"
                  type="text"
                  required
                  placeholder="路径标识 (如 tech)"
                  value={tabSlug}
                  onChange={(e) => setTabSlug(e.target.value)}
                />
                <Input
                  size="sm"
                  type="text"
                  required
                  placeholder="显示名称"
                  value={tabName}
                  onChange={(e) => setTabName(e.target.value)}
                />
                <Input
                  size="sm"
                  type="number"
                  placeholder="排序"
                  value={tabOrder}
                  onChange={(e) => setTabOrder(e.target.value)}
                />
              </div>
              <Button type="submit" size="sm" disabled={busy}>
                创建分类
              </Button>
            </form>

            <form
              onSubmit={handleCreateNode}
              className="space-y-2.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] p-3"
            >
              <div className="font-medium text-[var(--hp-text-primary)]">新建社区版块</div>
              <div className="grid grid-cols-3 gap-2">
                <NativeSelect
                  selectSize="sm"
                  value={nodeTabSlug}
                  onChange={(e) => setNodeTabSlug(e.target.value)}
                >
                  {tabs.map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.name} ({t.slug})
                    </option>
                  ))}
                </NativeSelect>
                <Input
                  size="sm"
                  type="text"
                  required
                  placeholder="版块标识"
                  value={nodeSlug}
                  onChange={(e) => setNodeSlug(e.target.value)}
                />
                <Input
                  size="sm"
                  type="text"
                  required
                  placeholder="版块显示名称"
                  value={nodeName}
                  onChange={(e) => setNodeName(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--hp-text-secondary)]">
                  <Checkbox
                    checked={nodeTrade}
                    onCheckedChange={(checked) => setNodeTrade(checked === true)}
                  />
                  <span>允许发布交易帖</span>
                </label>
                <Button type="submit" size="sm" disabled={busy || !nodeTabSlug}>
                  创建版块
                </Button>
              </div>
            </form>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <div className="font-medium text-[var(--hp-text-secondary)]">
                全部分类 ({tabs.length})
              </div>
              <List>
                {tabs.map((tab) => (
                  <ListItem
                    key={tab.slug}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                  >
                    <span>
                      <span className="font-mono text-[var(--hp-text-primary)]">{tab.slug}</span> ·{" "}
                      {tab.name}（排序 {tab.sortOrder}）
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={busy}
                      onClick={() => handleToggleTabActive(tab)}
                    >
                      {tab.isActive ? "停用" : "启用"}
                    </Button>
                  </ListItem>
                ))}
              </List>
            </div>

            <div className="space-y-1.5">
              <div className="font-medium text-[var(--hp-text-secondary)]">
                全部版块 ({nodes.length})
              </div>
              <div className="max-h-52 overflow-y-auto">
                <List>
                  {nodes.map((node) => (
                    <ListItem
                      key={node.slug}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                    >
                      <span className="truncate">
                        <span className="font-mono text-[var(--hp-text-primary)]">{node.slug}</span>{" "}
                        · {node.name} [{node.tabSlug}]
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant={node.isTradeEnabled ? "secondary" : "outline"}
                          size="xs"
                          disabled={busy}
                          onClick={() => handleToggleNodeFlag(node, "isTradeEnabled")}
                          className={
                            node.isTradeEnabled
                              ? "border-[var(--hp-trade-border)] bg-[var(--hp-trade-bg)] text-[var(--hp-trade-fg)]"
                              : undefined
                          }
                        >
                          {node.isTradeEnabled ? "交易开" : "交易关"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busy}
                          onClick={() => handleToggleNodeFlag(node, "isActive")}
                        >
                          {node.isActive ? "启用中" : "已停用"}
                        </Button>
                      </div>
                    </ListItem>
                  ))}
                </List>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
      ) : null}

      {/* 社区置顶帖子管理（支持全站/版块范围、优先级权重与自动过期） */}
      {isVisible("community") ? (
      <Card id="admin-pinned-topics">
        <CardHeader>
          <CardTitle>2. 置顶帖子聚合管理</CardTitle>
          <CardDescription>
            管理全站与各版块置顶帖子、排序权重及自动过期时间；首页与版块顶部轮播框按优先级自动聚合展示且不与普通列表重复。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              clearFeedback();
              const targetId = pinTopicId.trim();
              if (!targetId) return;
              setBusy(true);
              try {
                const hours = pinExpiresHours.trim() ? Number(pinExpiresHours.trim()) : null;
                const expiresIso =
                  hours && Number.isFinite(hours) && hours > 0
                    ? new Date(Date.now() + hours * 3600 * 1000).toISOString()
                    : null;
                const res = await fetch(
                  `/api/v1/moderation/topics/${encodeURIComponent(targetId)}`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "pin",
                      pinScope,
                      pinPriority: Number(pinPriority) || 0,
                      pinExpiresAt: expiresIso,
                      reason: pinReason.trim() || "管理员设置置顶帖子",
                    }),
                  }
                );
                const data = (await res.json().catch(() => ({}))) as {
                  ok?: boolean;
                  error?: { message?: string };
                };
                if (!res.ok || !data.ok) {
                  setError(data.error?.message ?? "设置置顶失败");
                  return;
                }
                const listRes = await fetch("/api/v1/admin/pinned-topics");
                if (listRes.ok) {
                  const listJson = (await listRes.json()) as { items: TopicListItem[] };
                  setPinnedTopics(listJson.items);
                }
                setPinTopicId("");
                setPinReason("");
                setNotice(`已置顶帖子 ${targetId}（范围：${pinScope === "global" ? "全站置顶" : "版块置顶"}）`);
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-2 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] p-3 sm:grid-cols-5"
          >
            <Input
              size="sm"
              type="text"
              required
              placeholder="帖子编号（12位）"
              value={pinTopicId}
              onChange={(e) => setPinTopicId(e.target.value)}
              className="font-mono"
            />
            <NativeSelect
              selectSize="sm"
              value={pinScope}
              onChange={(e) => setPinScope(e.target.value === "global" ? "global" : "node")}
            >
              <option value="global">全站置顶</option>
              <option value="node">版块置顶</option>
            </NativeSelect>
            <Input
              size="sm"
              type="number"
              placeholder="权重（如 10）"
              value={pinPriority}
              onChange={(e) => setPinPriority(e.target.value)}
            />
            <Input
              size="sm"
              type="number"
              min={1}
              placeholder="有效期（小时，留空永久）"
              value={pinExpiresHours}
              onChange={(e) => setPinExpiresHours(e.target.value)}
            />
            <div className="flex gap-2">
              <Input
                size="sm"
                type="text"
                required
                placeholder="置顶理由"
                value={pinReason}
                onChange={(e) => setPinReason(e.target.value)}
                className="min-w-0 flex-1"
              />
              <Button type="submit" size="sm" disabled={busy} className="shrink-0">
                设顶
              </Button>
            </div>
          </form>

          {pinnedTopics.length === 0 ? (
            <EmptyState compact title="当前无生效置顶帖子" />
          ) : (
            <List>
              {pinnedTopics.map((pt) => (
                <ListItem
                  key={pt.publicId}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={pt.pinScope === "global" ? "accent" : "info"}>
                        {pt.pinScope === "global" ? "全站置顶" : "版块置顶"}
                      </Badge>
                      <span className="font-mono text-[11px] text-[var(--hp-text-muted)]">
                        {pt.publicId}
                      </span>
                      <span className="font-medium text-[var(--hp-text-primary)]">{pt.title}</span>
                    </div>
                    <div className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
                      版块：{pt.node.name} · 权重：{pt.pinPriority}
                      {pt.pinExpiresAt ? ` · 到期：${formatDateTimeCn(pt.pinExpiresAt)}` : " · 长期置顶"}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={busy}
                    onClick={async () => {
                      clearFeedback();
                      setBusy(true);
                      try {
                        const res = await fetch(
                          `/api/v1/moderation/topics/${encodeURIComponent(pt.publicId)}`,
                          {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "unpin", reason: "管理员在置顶列表取消置顶" }),
                          }
                        );
                        if (res.ok) {
                          setPinnedTopics((prev) => prev.filter((x) => x.publicId !== pt.publicId));
                          setNotice(`已取消置顶帖子 ${pt.publicId}`);
                          router.refresh();
                        }
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    取消置顶
                  </Button>
                </ListItem>
              ))}
            </List>
          )}
        </CardContent>
      </Card>
      ) : null}

      {/* 2. Moderator 授权管理 */}
      {isVisible("users") ? (
      <Card id="admin-moderators">
        <CardHeader>
          <CardTitle>2. 全站及版块版主委任与撤销</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-4">
            <Input
              size="sm"
              type="text"
              placeholder="用户名或会员编号"
              value={modTarget}
              onChange={(e) => setModTarget(e.target.value)}
            />
            <NativeSelect
              selectSize="sm"
              value={modScope}
              onChange={(e) => setModScope(e.target.value === "global" ? "global" : "node")}
            >
              <option value="node">指定版块范围</option>
              <option value="global">全站版主</option>
            </NativeSelect>
            {modScope === "node" ? (
              <NativeSelect
                selectSize="sm"
                value={modNodeSlug}
                onChange={(e) => setModNodeSlug(e.target.value)}
              >
                {nodes.map((n) => (
                  <option key={n.slug} value={n.slug}>
                    {n.name} ({n.slug})
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <div className="flex items-center px-2 text-[var(--hp-text-muted)]">全站版块生效</div>
            )}
            <Input
              size="sm"
              type="text"
              placeholder="审计原因（必填）"
              value={modReason}
              onChange={(e) => setModReason(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => handleAssignModerator(false)}
            >
              授予版主权限
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => handleAssignModerator(true)}
            >
              撤销版主权限
            </Button>
          </div>
          {bindings.length > 0 ? (
            <List>
              {bindings.map((b) => (
                <ListItem
                  key={`${b.accountPublicId}-${b.nodeSlug}`}
                  className="flex justify-between gap-2 px-2.5 py-1.5"
                >
                  <span>
                    @{b.username ?? b.accountPublicId} ({b.accountPublicId}) →{" "}
                    <span className="font-mono">{b.nodeSlug}</span> ({b.nodeName})
                  </span>
                  <span className="text-[var(--hp-text-muted)]">{b.createdAt.slice(0, 10)}</span>
                </ListItem>
              ))}
            </List>
          ) : null}
        </CardContent>
      </Card>
      ) : null}

      {/* 3. 信任等级手动调整与解除 */}
      {isVisible("users") ? (
      <Card id="admin-trust-level">
        <CardHeader>
          <CardTitle>3. 信任等级手动调整与覆盖解除</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSetTlOverride} className="space-y-2.5">
            <div className="grid gap-2 sm:grid-cols-4">
              <Input
                size="sm"
                type="text"
                required
                placeholder="用户名或会员编号"
                value={tlTarget}
                onChange={(e) => setTlTarget(e.target.value)}
              />
              <NativeSelect
                selectSize="sm"
                value={tlLevel}
                onChange={(e) => setTlLevel(e.target.value)}
              >
                {[0, 1, 2, 3, 4, 5, 6, 7].map((lvl) => (
                  <option key={lvl} value={String(lvl)}>
                    手动覆盖至 {lvl} 级
                  </option>
                ))}
              </NativeSelect>
              <Input
                size="sm"
                type="text"
                required
                placeholder="调整/解除审计原因"
                value={tlReason}
                onChange={(e) => setTlReason(e.target.value)}
                className="sm:col-span-2"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={handleLookupTrustLevel}
              >
                查询当前状态
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                设置手动覆盖
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={handleClearTlOverride}
              >
                解除覆盖（恢复自动评估）
              </Button>
            </div>
            {tlLookupResult ? (
              <div className="rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-2.5 py-1.5 text-[var(--hp-text-secondary)]">
                {tlLookupResult}
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>
      ) : null}

      {/* 4. 注册模式开关与一次性邀请码 */}
      {isVisible("users") ? (
      <Card id="admin-registration">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle>4. 注册准入开关与一次性邀请码管理</CardTitle>
          <div className="flex items-center gap-2">
            <span className="text-[var(--hp-text-muted)]">
              当前模式：
              <strong className="text-[var(--hp-text-primary)]">
                {regMode === "invite_only" ? "仅限邀请码注册" : "开放注册"}
              </strong>
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={() =>
                handleSwitchRegistrationMode(regMode === "invite_only" ? "open" : "invite_only")
              }
            >
              切换为{regMode === "invite_only" ? "开放注册" : "仅邀请码注册"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleCreateInvite} className="flex flex-wrap items-center gap-2">
            <Input
              size="sm"
              type="text"
              placeholder="邀请码备注（可选）"
              value={inviteNote}
              onChange={(e) => setInviteNote(e.target.value)}
              className="max-w-52"
            />
            <Input
              size="sm"
              type="number"
              min="1"
              placeholder="有效小时数"
              value={inviteExpiresHours}
              onChange={(e) => setInviteExpiresHours(e.target.value)}
              className="w-28"
            />
            <Button type="submit" size="sm" disabled={busy}>
              生成一次性邀请码
            </Button>
          </form>

          {latestCreatedCode ? (
            <Alert variant="warning" title="新生成邀请码（请立即复制，刷新后不可再查看明文）">
              <span className="font-mono">{latestCreatedCode}</span>
            </Alert>
          ) : null}

          <div className="max-h-48 overflow-y-auto">
            <List>
              {invites.map((inv) => (
                <ListItem
                  key={inv.publicId}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                >
                  <span>
                    <span className="font-mono">{inv.codePreview}</span> · [{formatInviteCodeStatus(inv.status)}]
                    {inv.note ? ` · ${inv.note}` : ""}
                    {inv.usedByUsername ? ` · 使用者 @${inv.usedByUsername}` : ""}
                  </span>
                  {inv.status === "unused" ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="xs"
                      disabled={busy}
                      onClick={() => handleRevokeInvite(inv.publicId)}
                    >
                      作废
                    </Button>
                  ) : null}
                </ListItem>
              ))}
            </List>
          </div>
        </CardContent>
      </Card>
      ) : null}

      {/* 5A. 永久封禁账号 */}
      {isVisible("users") ? (
      <Card id="admin-ban" className="border-[var(--hp-error-border)]">
        <CardHeader>
          <CardTitle className="text-[var(--hp-error-fg)]">
            5A. 永久封禁账号（即时吊销全部会话）
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePermanentBan} className="space-y-2.5">
            <Input
              size="sm"
              type="text"
              required
              placeholder="目标用户名或会员编号"
              value={banTarget}
              onChange={(e) => setBanTarget(e.target.value)}
            />
            <Input
              size="sm"
              type="text"
              required
              placeholder="永久封禁依据与原因（必填，记入审计日志）"
              value={banReason}
              onChange={(e) => setBanReason(e.target.value)}
            />
            <Button type="submit" variant="destructive" size="sm" disabled={busy}>
              确认永久封禁
            </Button>
          </form>
        </CardContent>
      </Card>
      ) : null}

      {/* 5B. 系统可配置策略参数 */}
      {isVisible("settings") ? (
      <Card id="admin-config">
        <CardHeader>
          <CardTitle>5B. 系统可配置策略参数</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveConfig} className="space-y-2.5">
            <NativeSelect
              selectSize="sm"
              value={selectedConfigKey}
              onChange={(e) => {
                const nextKey = e.target.value;
                setSelectedConfigKey(nextKey as typeof selectedConfigKey);
                const found = configs.find((c) => c.key === nextKey);
                setConfigJsonText(JSON.stringify(found?.value ?? null, null, 2));
              }}
            >
              {configs.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.key} — {c.description}
                </option>
              ))}
            </NativeSelect>
            <Textarea
              rows={4}
              value={configJsonText}
              onChange={(e) => setConfigJsonText(e.target.value)}
              className="font-mono text-[11px]"
            />
            <div className="flex gap-2">
              <Input
                size="sm"
                type="text"
                placeholder="修改备注（可选）"
                value={configReason}
                onChange={(e) => setConfigReason(e.target.value)}
                className="flex-1"
              />
              <Button type="submit" size="sm" disabled={busy}>
                保存配置
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      ) : null}

      {isVisible("settings") ? (
      <Card id="admin-email-allowlist">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle>6. 中央邮箱域名白名单管理</CardTitle>
            <CardDescription>
              遵循默认拒绝策略：空白名单期间禁止普通注册、登录与发信；新增或移除域名均要求完成管理员密码重验证并即时生效，禁止删空全站最后一条启用域名。
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setAllowlistBatchMode((v) => !v)}
          >
            {allowlistBatchMode ? "切换单条添加" : "切换批量添加"}
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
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
                  setError(
                    data.error?.message ?? "添加白名单域名失败（若提示重验证，请先完成上方密码重验证）"
                  );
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
              <Textarea
                rows={3}
                required
                placeholder="批量输入多个允许域名（每行或逗号分隔，最多 100 条），例如：&#10;example.com&#10;corp.example.org"
                value={allowlistBatchInput}
                onChange={(e) => setAllowlistBatchInput(e.target.value)}
                className="font-mono sm:col-span-2"
              />
            ) : (
              <Input
                size="sm"
                type="text"
                required
                placeholder="允许域名（例如 example.com）"
                value={allowlistDomainInput}
                onChange={(e) => setAllowlistDomainInput(e.target.value)}
              />
            )}
            <Input
              size="sm"
              type="text"
              required
              placeholder="审批/变更理由（必填，写不可篡改审计）"
              value={allowlistReason}
              onChange={(e) => setAllowlistReason(e.target.value)}
            />
            <Input
              size="sm"
              type="text"
              placeholder="备注（可选）"
              value={allowlistNote}
              onChange={(e) => setAllowlistNote(e.target.value)}
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--hp-text-secondary)]">
              <Checkbox
                checked={allowlistSubdomains}
                onCheckedChange={(checked) => setAllowlistSubdomains(checked === true)}
              />
              显式允许子域名（默认关闭）
            </label>
            <Button type="submit" size="sm" disabled={busy} className="sm:col-span-2">
              {allowlistBatchMode ? "批量新增 / 启用允许域名" : "新增 / 启用允许域名"}
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--hp-border-soft)] pt-2.5">
            <Input
              size="sm"
              type="search"
              placeholder="按域名检索..."
              value={allowlistSearchQuery}
              onChange={(e) => setAllowlistSearchQuery(e.target.value)}
              className="max-w-52"
            />
            <NativeSelect
              selectSize="sm"
              aria-label="白名单状态筛选"
              value={allowlistStatusFilter}
              onChange={(e) =>
                setAllowlistStatusFilter(e.target.value as "all" | "enabled" | "disabled")
              }
              className="w-auto"
            >
              <option value="all">全部状态</option>
              <option value="enabled">仅已启用</option>
              <option value="disabled">仅已移出</option>
            </NativeSelect>
            <Button
              type="button"
              variant="outline"
              size="sm"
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
            >
              搜索 / 刷新
            </Button>
          </div>

          <div className="space-y-1.5">
            {allowlistEntries.length === 0 ? (
              <EmptyState
                compact
                title="当前无匹配的邮箱域名记录"
                description="若全站无启用记录，系统将处于默认拒绝保护态（禁止未配置域名注册与收发邮件）。"
              />
            ) : (
              <List>
                {allowlistEntries.map((item) => (
                  <ListItem
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium text-[var(--hp-text-primary)]">
                        {item.normalizedDomain}
                      </span>
                      <Badge variant={item.isEnabled ? "success" : "subtle"}>
                        {item.isEnabled ? "已启用" : "已禁用"}
                      </Badge>
                      {item.allowSubdomains ? <Badge variant="warning">含子域名</Badge> : null}
                      <span className="text-[11px] text-[var(--hp-text-muted)]">
                        操作人：{item.createdByUsername ?? "系统/CLI"} · 更新于{" "}
                        {item.updatedAt.slice(0, 16).replace("T", " ")} UTC
                      </span>
                    </div>
                    {item.isEnabled ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="xs"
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
                            setNotice(
                              `已移出允许域名（已有该域未验证及队列邮件将被拦截）：${item.normalizedDomain}`
                            );
                            router.refresh();
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        移出
                      </Button>
                    ) : null}
                  </ListItem>
                ))}
              </List>
            )}
          </div>

          {allowlistAudits.length > 0 ? (
            <div className="space-y-1 border-t border-[var(--hp-border-soft)] pt-2 text-[11px] text-[var(--hp-text-muted)]">
              <div className="font-medium text-[var(--hp-text-secondary)]">最近修改记录：</div>
              {allowlistAudits.slice(0, 5).map((a) => (
                <div key={a.publicId}>
                  {a.createdAt.slice(0, 16).replace("T", " ")} UTC · {formatAllowlistAuditAction(a.action)} ·{" "}
                  <span className="font-mono">{a.normalizedDomain}</span> · {a.actorLabel}（
                  {a.reason}）
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
      ) : null}

      {/* 地区准入开关（V2-T05） */}
      {isVisible("compliance") ? (
      <Card id="admin-jurisdictions">
        <CardHeader>
          <CardTitle>地区准入与合规开关</CardTitle>
          <CardDescription>
            未配置的国家或地区代码（ISO 3166-1 两位代码）默认拒绝商家入驻；请求来源地址仅作风控参考，绝不替代声明地校验。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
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
            <Input
              size="sm"
              type="text"
              maxLength={2}
              required
              placeholder="ISO 2位代码 (如 SG / JP / US)"
              value={jurCountryCode}
              onChange={(e) => setJurCountryCode(e.target.value.toUpperCase())}
              className="uppercase"
            />
            <Input
              size="sm"
              type="number"
              min={13}
              max={120}
              placeholder="最低年龄门槛（可留空）"
              value={jurMinAge}
              onChange={(e) => setJurMinAge(e.target.value)}
            />
            <Input
              size="sm"
              type="number"
              min={1}
              max={365}
              placeholder="隐私请求处理期限天数（可留空）"
              value={jurSlaDays}
              onChange={(e) => setJurSlaDays(e.target.value)}
            />
            <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
              <label className="flex cursor-pointer items-center gap-1.5 text-[var(--hp-text-secondary)]">
                <Checkbox
                  checked={jurIndividual}
                  onCheckedChange={(checked) => setJurIndividual(checked === true)}
                />
                允许个人商家
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-[var(--hp-text-secondary)]">
                <Checkbox
                  checked={jurBusiness}
                  onCheckedChange={(checked) => setJurBusiness(checked === true)}
                />
                允许企业商家
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-[var(--hp-text-secondary)]">
                <Checkbox
                  checked={jurTrade}
                  onCheckedChange={(checked) => setJurTrade(checked === true)}
                />
                允许交易功能
              </label>
            </div>
            <Input
              size="sm"
              type="text"
              placeholder="内部合规备注（不对外展示）"
              value={jurNotes}
              onChange={(e) => setJurNotes(e.target.value)}
            />
            <Input
              size="sm"
              type="text"
              required
              placeholder="操作审计理由（必填）"
              value={jurReason}
              onChange={(e) => setJurReason(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={busy}>
              保存地区策略
            </Button>
          </form>

          {jurisdictionList.length === 0 ? (
            <EmptyState
              compact
              title="暂未配置任何开放国家/地区"
              description="所有国家默认拒绝商家入驻。"
            />
          ) : (
            <List>
              {jurisdictionList.map((item) => (
                <ListItem
                  key={item.countryCode}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-[var(--hp-text-primary)]">
                      {item.countryCode}
                    </span>
                    <Badge variant={item.individualMerchantEnabled ? "success" : "subtle"}>
                      个人商家：{item.individualMerchantEnabled ? "开" : "关"}
                    </Badge>
                    <Badge variant={item.businessMerchantEnabled ? "success" : "subtle"}>
                      企业商家：{item.businessMerchantEnabled ? "开" : "关"}
                    </Badge>
                    <Badge variant={item.tradeEnabled ? "trade" : "subtle"}>
                      交易：{item.tradeEnabled ? "开" : "关"}
                    </Badge>
                    {item.minimumAge !== null ? <span>最小年龄：{item.minimumAge}</span> : null}
                    {item.privacyRequestSlaDays !== null ? (
                      <span>处理期限：{item.privacyRequestSlaDays} 天</span>
                    ) : null}
                  </div>
                  {item.notes ? (
                    <span className="text-[var(--hp-text-muted)]">{item.notes}</span>
                  ) : null}
                </ListItem>
              ))}
            </List>
          )}
        </CardContent>
      </Card>
      ) : null}

      {/* 隐私权利请求队列（V2-T06） */}
      {isVisible("compliance") ? (
      <Card id="admin-privacy-requests">
        <CardHeader>
          <CardTitle>隐私权利请求处理队列</CardTitle>
          <CardDescription>
            支持审批数据导出、更正与删除请求，并记录人工合规交付与审计依据。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              clearFeedback();
              setBusy(true);
              try {
                const target = privacyActionTarget.trim();
                if (!target) {
                  setError("请输入需要处置的隐私请求单号");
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
                setNotice(`已处置隐私请求 ${target}（状态更新为：${formatPrivacyRequestStatus(privacyActionStatus)}）`);
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            <Input
              size="sm"
              type="text"
              required
              placeholder="请求编号"
              value={privacyActionTarget}
              onChange={(e) => setPrivacyActionTarget(e.target.value)}
            />
            <NativeSelect
              selectSize="sm"
              value={privacyActionStatus}
              onChange={(e) => setPrivacyActionStatus(e.target.value as PrivacyRequestStatus)}
            >
              <option value="under_review">审核中</option>
              <option value="in_progress">处理中</option>
              <option value="completed">已完成 / 执行删除</option>
              <option value="rejected">已驳回</option>
            </NativeSelect>
            <Input
              size="sm"
              type="text"
              required
              placeholder="审核操作审计理由（必填）"
              value={privacyReason}
              onChange={(e) => setPrivacyReason(e.target.value)}
            />
            <Input
              size="sm"
              type="text"
              placeholder="对申请人展示的结果摘要（不含内部备注）"
              value={privacyResolutionSummary}
              onChange={(e) => setPrivacyResolutionSummary(e.target.value)}
              className="sm:col-span-2"
            />
            <Input
              size="sm"
              type="text"
              placeholder="内部合规备注（不对外导出）"
              value={privacyInternalNotes}
              onChange={(e) => setPrivacyInternalNotes(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={busy} className="sm:w-fit">
              提交隐私处置
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Input
              type="search"
              size="sm"
              placeholder="按请求编号、邮箱掩码或状态关键词筛选..."
              value={privacySearch}
              onChange={(e) => setPrivacySearch(e.target.value)}
              className="max-w-xs"
            />
            <span className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
              共 {privacyList.length} 条记录
            </span>
          </div>

          {privacyList.length === 0 ? (
            <EmptyState compact title="当前暂无待处置隐私请求" />
          ) : (
            <List>
              {privacyList
                .filter((item) => {
                  const q = privacySearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    item.publicId.toLowerCase().includes(q) ||
                    item.requesterEmailMasked.toLowerCase().includes(q) ||
                    formatPrivacyRequestType(item.requestType).includes(q) ||
                    formatPrivacyRequestStatus(item.status).includes(q)
                  );
                })
                .map((item) => (
                <ListItem
                  key={item.publicId}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-[var(--hp-text-primary)]">
                      {item.publicId}
                    </span>
                    <span>{formatPrivacyRequestType(item.requestType)}</span>
                    <Badge variant="subtle">{formatPrivacyRequestStatus(item.status)}</Badge>
                    <span>{item.requesterEmailMasked}</span>
                    <span className="text-[var(--hp-text-muted)]">
                      {formatPrivacyDeliveryChannel(item.deliveryChannel)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => setPrivacyActionTarget(item.publicId)}
                  >
                    选中处置
                  </Button>
                </ListItem>
              ))}
            </List>
          )}
        </CardContent>
      </Card>
      ) : null}

      {/* 商家主体认证审核（V2-T10） */}
      {isVisible("merchants") ? (
      <Card id="admin-merchant-applications">
        <CardHeader>
          <CardTitle>商家认证审核队列</CardTitle>
          <CardDescription>
            核验通过仅将商家经营态更新为已认证，绝不自动提升关联账号的社区信任等级。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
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
                setNotice(`已审核商家申请 ${target}（结果：${formatMerchantApplicationStatus(appDecision)}）`);
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            <Input
              size="sm"
              type="text"
              required
              placeholder="申请编号"
              value={appTargetId}
              onChange={(e) => setAppTargetId(e.target.value)}
            />
            <NativeSelect
              selectSize="sm"
              value={appDecision}
              onChange={(e) => setAppDecision(e.target.value as MerchantVerificationDecision)}
            >
              <option value="under_review">标记为审核中</option>
              <option value="needs_information">退回补充材料</option>
              <option value="verified">核验通过</option>
              <option value="rejected">拒绝申请</option>
            </NativeSelect>
            <Input
              size="sm"
              type="text"
              required
              placeholder="审核决定及理由说明（必填）"
              value={appNotes}
              onChange={(e) => setAppNotes(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={busy} className="sm:w-fit">
              提交商家审核结论
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Input
              type="search"
              size="sm"
              placeholder="按申请编号或商家名称检索..."
              value={merchantSearch}
              onChange={(e) => setMerchantSearch(e.target.value)}
              className="max-w-xs"
            />
            <span className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
              共 {merchantAppList.length} 项申请
            </span>
          </div>

          {merchantAppList.length === 0 ? (
            <EmptyState compact title="当前暂无商家认证申请记录" />
          ) : (
            <List>
              {merchantAppList
                .filter((app) => {
                  const q = merchantSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    app.publicId.toLowerCase().includes(q) ||
                    app.merchantDisplayName.toLowerCase().includes(q) ||
                    formatMerchantApplicationStatus(app.status).includes(q)
                  );
                })
                .map((app) => (
                <ListItem
                  key={app.publicId}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                >
                  <span>
                    <span className="font-mono">{app.publicId}</span> · {app.merchantDisplayName}（
                    {formatMerchantType(app.merchantType)}）· 申请状态：
                    {formatMerchantApplicationStatus(app.status)} · 经营态：
                    {formatMerchantOperatingStatus(app.operatingStatus)} · 证明件数：
                    {app.evidenceCount}
                  </span>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => setAppTargetId(app.publicId)}
                  >
                    选中审核
                  </Button>
                </ListItem>
              ))}
            </List>
          )}
        </CardContent>
      </Card>
      ) : null}

      <AdminV2GovernancePanels
        activeSection={activeSection}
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
