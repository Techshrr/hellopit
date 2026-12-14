import Link from "next/link";
import type { ReactNode } from "react";
import { getServerAcceptLanguageSuggestion, getServerLocale } from "@/app/_lib/viewer";
import { DailyCheckinCard } from "@/components/engagement/DailyCheckinCard";
import { NotificationBell } from "@/components/notification/NotificationBell";
import type { PublicSessionUser } from "@/modules/identity";
import type { PublicNode, PublicTab } from "@/modules/taxonomy";
import { t, type LanguageCode } from "@/shared/i18n";
import { LocaleToggle } from "./LocaleToggle";
import { ThemeToggle } from "./ThemeToggle";

export interface SiteShellProps {
  tabs: PublicTab[];
  nodes: PublicNode[];
  activeTabSlug?: string;
  activeNodeSlug?: string;
  viewer?: PublicSessionUser | null;
  locale?: LanguageCode;
  children: ReactNode;
}

export async function SiteShell({
  tabs,
  nodes,
  activeTabSlug,
  activeNodeSlug,
  viewer = null,
  locale: explicitLocale,
  children,
}: SiteShellProps) {
  const locale = explicitLocale ?? (await getServerLocale());
  const suggestedLocale = await getServerAcceptLanguageSuggestion(locale);

  return (
    <div className="min-h-screen bg-neutral-100 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      {/* 顶部导航栏 */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/95">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="shrink-0 text-base font-bold tracking-tight text-neutral-900 dark:text-neutral-50"
            >
              {t(locale, "site.name")}
            </Link>
            <form action="/search" method="GET" className="hidden w-64 sm:block">
              <input
                type="search"
                name="q"
                data-shortcut-search
                placeholder={t(locale, "nav.searchPlaceholder")}
                aria-label={t(locale, "nav.searchPlaceholder")}
                className="h-8 w-full rounded border border-neutral-300 bg-neutral-50 px-2.5 text-xs text-neutral-800 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:placeholder:text-neutral-500"
              />
            </form>
          </div>

          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <LocaleToggle currentLocale={locale} suggestedLocale={suggestedLocale} />
            <ThemeToggle />
            {viewer ? (
              <>
                <NotificationBell />
                {viewer.role === "moderator" || viewer.role === "admin" ? (
                  <Link
                    href="/moderation"
                    className="hidden rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50 sm:inline-block dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    {t(locale, "nav.moderation")}
                  </Link>
                ) : null}
                {viewer.role === "admin" ? (
                  <Link
                    href="/admin"
                    className="hidden rounded border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-800 hover:bg-neutral-50 sm:inline-block dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  >
                    {t(locale, "nav.admin")}
                  </Link>
                ) : null}
                <Link
                  href="/new"
                  className="whitespace-nowrap rounded bg-neutral-900 px-2 py-1 text-xs font-medium text-white hover:bg-neutral-800 sm:px-2.5 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
                >
                  {t(locale, "nav.newTopic")}
                </Link>
                <Link
                  href="/settings"
                  className="inline-flex min-w-0 max-w-[76px] items-center gap-1 rounded border border-neutral-200 px-1.5 py-1 text-xs font-medium text-neutral-800 hover:bg-neutral-50 sm:max-w-none sm:gap-1.5 sm:px-2.5 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <span className="truncate">{viewer.username}</span>
                  <span className="hidden rounded bg-neutral-100 px-1 py-0.5 text-[10px] text-neutral-600 sm:inline dark:bg-neutral-800 dark:text-neutral-300">
                    TL{viewer.trustLevel}
                  </span>
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-50 sm:inline-block dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  {t(locale, "nav.login")}
                </Link>
                <Link
                  href="/register"
                  className="hidden rounded bg-neutral-900 px-2 py-1 text-xs font-medium text-white hover:bg-neutral-800 sm:inline-block dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
                >
                  {t(locale, "nav.register")}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 顶层 Tab 聚合导航条 */}
      <nav
        aria-label="顶层 Tab 频道"
        className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div className="mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-3 py-2 sm:px-4">
          <Link
            href="/"
            className={`shrink-0 rounded px-2.5 py-1 text-xs font-medium transition ${
              !activeTabSlug && !activeNodeSlug
                ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
            }`}
          >
            {t(locale, "nav.allTabs")}
          </Link>
          {tabs.map((tab) => {
            const isActive = activeTabSlug === tab.slug;
            return (
              <Link
                key={tab.slug}
                href={`/?tab=${encodeURIComponent(tab.slug)}`}
                className={`shrink-0 rounded px-2.5 py-1 text-xs font-medium transition ${
                  isActive
                    ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                    : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
                }`}
              >
                {tab.name}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* 紧凑两栏主区域（桌面端主栏 + 300px 侧栏，移动端自适应单栏） */}
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-3 py-4 sm:px-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <main className="min-w-0 space-y-3">{children}</main>

        <aside className="min-w-0 space-y-3">
          {/* 个人卡片与签到占位（未验证账户按匿名访客降级，不暴露私有信息） */}
          <section className="rounded border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {viewer ? viewer.username : t(locale, "sidebar.welcomeTitle")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              {viewer
                ? t(locale, "sidebar.memberBadge", { trustLevel: viewer.trustLevel })
                : t(locale, "sidebar.welcomeDesc")}
            </p>
            <div className="mt-2.5 border-t border-neutral-100 pt-2 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              {viewer ? <DailyCheckinCard /> : t(locale, "sidebar.checkinPlaceholder")}
            </div>
          </section>

          {/* Node 导航 */}
          <section className="rounded border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <h2 className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
              {t(locale, "sidebar.nodesTitle")}
            </h2>
            {nodes.length === 0 ? (
              <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                {t(locale, "taxonomy.emptyTabs")}
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {nodes.map((node) => {
                  const isActive = activeNodeSlug === node.slug;
                  return (
                    <Link
                      key={node.slug}
                      href={`/n/${encodeURIComponent(node.slug)}`}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs transition ${
                        isActive
                          ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
                          : "border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                      }`}
                    >
                      <span>{node.name}</span>
                      {node.isTradeEnabled ? (
                        <span className="rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                          {t(locale, "taxonomy.tradeEnabledBadge")}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* 热议占位 */}
          <section className="rounded border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900">
            <h2 className="text-xs font-semibold tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
              {t(locale, "sidebar.hotTopicsTitle")}
            </h2>
            <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
              {t(locale, "sidebar.hotTopicsEmpty")}
            </p>
          </section>
        </aside>
      </div>

      <footer className="mx-auto max-w-6xl px-3 pb-6 text-xs text-neutral-500 sm:px-4 dark:text-neutral-500">
        <span>{t(locale, "nav.shortcutsHint")}</span>
      </footer>
    </div>
  );
}
