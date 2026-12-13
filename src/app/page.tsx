import { zhCN } from "@/shared/copy/zh-CN";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <header className="border-b border-neutral-200 pb-4 dark:border-neutral-800">
        <h1 className="text-xl font-semibold tracking-tight">{zhCN.site.name}</h1>
        <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
          {zhCN.site.tagline}
        </p>
      </header>
      <section className="mt-6 rounded-lg border border-neutral-200 bg-white p-6 text-sm text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
        <p>工程底座已就绪，核心社区与轻量交易功能正在按 V1 切片逐步交付。</p>
      </section>
    </main>
  );
}
