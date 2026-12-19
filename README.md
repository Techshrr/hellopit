# HelloPit

> 「融合高信息密度讨论秩序与现代高频互动体验的技术社区及轻量交易信息平台」

HelloPit（当前版本 `2.0.0-rc.1`）面向技术社区成员与轻量交易协作场景，提供清晰的「分类 → 版块 → 帖子 → 回复」讨论结构。平台保留按时间线性编号的楼层秩序（`#1`、`#2`…）与软删除占位机制，结合不可篡改时间戳补充内容（Append）、渐进式八级信任等级（TL0–TL7）与全站无刷新实时更新（SSE）。同时内置独立个人/企业商家认证与五态轻量交易记录（明确不做资金托管、支付结算与平台仲裁），并配套公开处罚公示、词级防灌水、动态品牌资产配置与进程隔离的在线更新系统。

---

## 1. 技术栈一览

| 层级 | 技术选型 | 说明 |
| :--- | :--- | :--- |
| 前端框架 | Next.js 16（App Router Standalone）+ React 19 | 服务端渲染、守卫后局部 `<Suspense>` 骨架屏流式渲染 |
| 语言与校验 | TypeScript 5.8 + Zod 3 | 端到端强类型与运行时入参校验 |
| 数据库与 ORM | PostgreSQL 17 + Drizzle ORM | 两阶段咨询锁迁移（`0000`–`0037`）、GIN 全文索引 |
| 缓存与队列 | Redis 7（AOF）+ BullMQ 6 | 会话缓存、限流、防灌水冷却、SSE Pub/Sub 与异步任务 |
| 样式与组件 | Tailwind CSS 4 + Radix UI + Lucide React | 纯净中性设计系统 2.0、6 套独立布局壳层 |
| 测试体系 | Vitest 3 + Playwright 1.66 | 单元、真实 PG/Redis 集成、HTTP 契约与浏览器 E2E |
| 容器与部署 | Docker + Docker Compose | 同镜像多进程（`web`、`worker`、`updater`）自托管 |

---

## 2. Quick Start（5 分钟跑起来）

### 2.1 Docker Compose 一键启动（生产/预览模式）

```bash
git clone https://github.com/Techshrr/hellopit.git
cd hellopit
cp .env.example .env        # 按下方说明填写必填变量
docker compose up --build   # 启动 postgres + redis + web + worker
# 浏览器访问 http://localhost:3000，健康检查 GET http://localhost:3000/api/health
```

首次启动完成后，执行以下三步完成初始化：

1. 生成一次性安装口令：
   ```bash
   docker compose exec web node dist/init-setup-token.cjs --actor "ops-init" --ttl-minutes 60
   ```
2. 浏览器访问 `/setup`，输入口令并创建首位超级管理员（完成后 `/setup` 永久锁定）。
3. 访问 `/admin/login` 进入后台 `/admin`，配置中央邮箱域名白名单、网站品牌信息与法律政策版本。

### 2.2 本地开发模式（`pnpm dev`）

```bash
pnpm install --frozen-lockfile
cp .env.example .env
# 启动本地 PostgreSQL 17 与 Redis 7（或使用隔离测试库 docker compose -f docker-compose.test.yml up -d）
pnpm db:migrate
pnpm dev                    # 访问 http://localhost:3000
# 另开终端启动后台 Worker（可选，用于邮件/定时任务）
pnpm worker
```

### 2.3 `.env` 必填变量与默认值说明

| 类别 | 变量名 | 是否必填 | 默认值 / 说明 |
| :--- | :--- | :--- | :--- |
| 数据库与缓存 | `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | 生产必改 | 本地默认 `hellopit`（Compose 内会自动拼装 `DATABASE_URL`） |
| 数据库连接 | `DATABASE_URL` / `REDIS_URL` | 本地开发必填 | `postgresql://hellopit:hellopit@127.0.0.1:5432/hellopit` / `redis://127.0.0.1:6379` |
| 站点访问 | `APP_URL` / `WEB_BIND_HOST` / `WEB_PORT` | 生产必填 | 默认 `http://localhost:3000` / `127.0.0.1` / `3000` |
| 安全Cookie | `AUTH_COOKIE_SECURE` | 生产 HTTPS 建议 `true` | 本地开发保持注释或 `false` |
| 邮件传输 | `MAIL_TRANSPORT` / `MAIL_FROM` | 生产必填 | 默认 `fake`；生产可选 `smtp` / `http` 并填入凭据 |
| 人机与 OAuth | `TURNSTILE_MODE` / `GITHUB_OAUTH_MODE` / `GOOGLE_OAUTH_MODE` | 生产按需 | 默认 `fake`；接入真实服务时改为 `cloudflare` / `github` / `google` |
| 对象存储 | `MEDIA_STORAGE_MODE` / `MEDIA_PUBLIC_BASE_URL` | 生产必填 | 默认 `fake`；生产务必使用独立 R2/S3 桶与隔离子域 |
| 敏件与去重密钥 | `MERCHANT_IDENTITY_HMAC_KEY_V1` / `MERCHANT_EVIDENCE_ENCRYPTION_KEY` | 生产**必填**（≥32位高熵） | 未配置时高敏商家认证链路拒绝明文落库 |
| 隔离测试库 | `TEST_DATABASE_URL` / `TEST_REDIS_URL` | 跑集成/HTTP 测试必填 | 默认对齐 `55432` / `56379` |

完整变量说明见 [docs/ops/ENV-AND-CONFIG-REFERENCE.md](docs/ops/ENV-AND-CONFIG-REFERENCE.md)。

---

## 3. 常用命令表

| 命令 | 说明 |
| :--- | :--- |
| `pnpm test` | 运行全量 Vitest（单元 + 真实 PG/Redis 集成 + HTTP 契约） |
| `pnpm test:unit` | 仅运行纯单元测试（`tests/unit`） |
| `pnpm test:integration` | 运行数据库与服务集成测试（`tests/integration`） |
| `pnpm test:http` | 运行真实 HTTP API 回归测试（`tests/http`） |
| `pnpm test:e2e` | 运行 Playwright 浏览器端到端测试 |
| `pnpm lint` | ESLint 检查（12 模块 DAG + UI 原语边界 + React Compiler） |
| `pnpm typecheck` | TypeScript 严格静态类型检查（`tsc --noEmit`） |
| `pnpm i18n:check` | 校验简体中文基础词条完整性 |
| `pnpm build` | 构建 Next.js Standalone 产物与 `dist/*.cjs` 运维脚本 |
| `pnpm db:generate` | 根据 Drizzle Schema 生成新的 SQL 迁移文件 |
| `pnpm db:migrate` | 执行两阶段数据库迁移（`0000`–`0037`） |

---

## 4. 文档导航

- **[GLOSSARY.md](GLOSSARY.md)** — **先读这个**：项目冻结领域语言与术语边界（含 `Skeleton` 与 Avoid 词约定）。
- **[docs/adr/](docs/adr/)** — 架构决策记录（**ADR-0001 至 ADR-0017**，包含新增公开处罚公示/防灌水 ADR-0016 与可转移活动积分 RFC ADR-0017）。
- **[docs/product/v2/](docs/product/v2/)** — V2 PRD、交付计划、审计与验收报告（含双视角 `/impeccable critique` 报告）。
- **[docs/design-system/](docs/design-system/)** — Design System 2.0、中文产品语言规范、排版表单与置顶轮播规范。
- **[docs/ops/](docs/ops/)** — 部署手册、Runbook、邮箱白名单、64 套模板及在线更新协议。
- **[AGENTS.md](AGENTS.md)** — AI 协作规范、12 模块 DAG 边界与 UI 约束。

---

## 5. 部署概要

- **详细配置手册**：请查阅 [docs/ops/DEPLOYMENT-AND-ENVIRONMENT.md](docs/ops/DEPLOYMENT-AND-ENVIRONMENT.md) 与 [docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md](docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md)。
- **Compose 四服务拓扑**（`docker-compose.yml`）：
  - `postgres`（`postgres:17-alpine`）：主数据库，挂载持久卷 `hellopit_pg_data`；
  - `redis`（`redis:7-alpine --appendonly yes`）：缓存、队列、防灌水冷却与 SSE 环形缓冲，挂载持久卷 `hellopit_redis_data`；
  - `web`：启动时先执行 `node dist/migrate.cjs`（PostgreSQL 咨询锁保护），再运行 `node server.js` 提供 SSR 与 API（含 `/api/health` 健康检查）；
  - `worker`：同样等待数据库健康并完成迁移后启动 `node dist/worker.cjs` 处理邮件、过期回收与定时任务。
- **当前版本能力基线**：
  - 数据库迁移覆盖 `0000`–`0037`（含公开简介 `accounts.bio`、置顶元数据与头像存储 `account_avatars`）；
  - 集中式邮件模板共 **64 套唯一模板**（覆盖 65 项业务场景，含 Google/GitHub OAuth 绑定与解绑通知及 RFC 8058 一键退订）；
  - 支持 Google OAuth 2.0/OIDC、GitHub OAuth 与 Cloudflare Turnstile 真实人机校验（默认 `fake` 便于本地运行）。
  - 可选独立特权守护进程 `hellopit-updater`（`dist/updater.cjs`）协同 `/admin/updates` 执行 Ed25519 验签升级与回滚。

---

## 6. License 与联系方式

- **仓库地址**：`https://github.com/Techshrr/hellopit`
- **授权协议**：当前仓库为私有/未显式附带开源 `LICENSE` 文件的预发布版本（`2.0.0-rc.1`），正式公开前请由项目所有者确定最终 License 策略。
- **问题反馈与联系**：请通过 GitHub Issues（`Techshrr/hellopit`）提交缺陷或建议；运行中站点的联系邮箱可在管理后台「系统设置」中独立配置。
