# 采用全栈 Modular Monolith 与 Docker 自托管部署

HelloPit 需要同时兼顾社区 SEO（SSR 首屏直出）、现代 SPA 交互流畅度、SSE 长连接推送及后台定时任务。我们决定采用 Next.js App Router + TypeScript + PostgreSQL + Drizzle ORM + Redis 构建全栈 Modular Monolith，并以 Docker 容器化部署到自有服务器，不绑定 Serverless 平台。这在保持单仓类型共享与低运维成本的同时，避免了 Serverless 冷启动、连接池瓶颈和长连接受限问题。

## Considered Options

- **Vercel / Cloudflare Serverless 部署**：免运维且边缘分发快，但对长连接 SSE、传统 PostgreSQL 连接池及自托管数据库扩展存在平台约束与供应商锁定。
- **独立后端微服务（如 Go/Rust API + 独立前端）**：运行时性能上限高，但在项目早期引入双语栈、跨服务契约维护和部署编排成本，拖慢核心产品迭代。

## Consequences

- 团队必须通过显式模块边界与代码纪律防止单体退化为大泥球。
- 运维需自行承担服务器监控、数据库备份与容器编排职责。
