# HelloPit 工程模块边界、迁移规范与前后端开发指南

> **架构形态**：Next.js App Router (16.5 Standalone) + React 19 + TypeScript + PostgreSQL 17 + Drizzle ORM + Redis 7 + BullMQ

---

## 1. 十二大业务模块与 ESLint DAG 边界

`eslint.config.mjs` 在源码层强制守护以下 12 个业务模块的单向依赖有向无环图，严禁跨模块直接写表或形成循环依赖，且 `src/app/**` 与 `src/worker/**` 仅允许从 `@/modules/<module>` 桶入口导入：

| 模块 | 职责与核心数据所有权 |
| :--- | :--- |
| `identity` | 账户、Argon2id 密码、GitHub OAuth、有状态 Session、中央邮箱域名白名单、Setup 引导 |
| `taxonomy` | 分类（`tabs`）与版块（`nodes`）树、排序与交易准入开关 |
| `media` | 图片上传安全校验（Magic Bytes + `sharp` 重编码去 EXIF）、S3/Fake 存储、孤儿资源清理 |
| `discussion` | 帖子（`topics`）、线性楼层（`replies`）、不可变补充（`appends`）、多置顶与交易主题元数据 |
| `engagement` | 点赞、每日签到、追加式积分流水（`credit_ledger`）、收藏/关注/忽略、TL0–TL7 自动评估 |
| `notification` | 站内通知、聚合提醒、62 集中邮件模板、RFC 8058 退订、退信抑制与投递审计 |
| `search` | PostgreSQL `tsvector` + GIN 全文索引同步与分页检索 |
| `legal` | 8 项不可变法律文档、用户同意留痕、ISO 3166-1 地区准入、隐私导出/删除工单 |
| `merchant` | 个人/企业商家主体、自然人多版本 HMAC 去重、三层 RBAC 授权、私有加密敏件审阅 |
| `marketplace` | `Trade Intent` 意向、`Trade Transaction` 五态交易记录、受控联系方式、进度、双盲评价与信誉 |
| `moderation` | 举报队列、全站/版块治理操作、隐藏/软删除/物理清除墓碑、不可篡改 `moderation_logs` |
| `updater` | 在线更新通道配置、Ed25519 清单校验、升级预检、维护模式与 `system_update_runs` 排队 |

共享基础设施统一位于 `src/shared/*`（`db`、`redis`、`realtime`、`branding`、`copy`、`i18n`、`outbox`、`queue`、`security`、`adapters`）。基础原语层 `src/components/ui/*` 与 `src/design-system/*` 受 `uiPrimitivesBoundaryRules` 保护，严禁导入业务模块、数据库或 `business` 组合组件。

---

## 2. 两阶段零停机 PostgreSQL 迁移规范（`src/shared/db/migrate.ts`）

多实例（Web / Worker / Updater）并发启动时统一调用 `runMigrationsWithLock`（CLI 打包为 `node dist/migrate.cjs`）：

1. **咨询锁协调**：通过 `SELECT pg_try_advisory_lock(88420191)` 在 Node 侧退避轮询抢锁，避免长空闲事务阻塞后续在线维护。
2. **Stage A（事务 DDL）**：在单事务内配置 `SET LOCAL lock_timeout` 并按序应用 `drizzle/0000`–`0035`。任意 SQL 报错或锁超时立即回滚并以非零码退出，阻断应用在损坏结构上启动。
3. **Stage B（非事务在线维护与自愈）**：在独立 autocommit 连接上执行 `CREATE INDEX CONCURRENTLY` 与 `VALIDATE CONSTRAINT`（例如 `20261216_01_topics_active_pinned_idx` 与 `20261216_02_validate_topics_pin_scope_chk`）。若曾中途中断导致 `indisvalid = false`，下一次启动会自动清理无效索引并重建。
4. **Expand-Contract 纪律**：新增字段必须保留合理默认值或允许 `NULL`，禁止破坏性删列以保证在线升级回滚时的向后兼容。

---

## 3. 核心接口分层速查

- **页面 SSR 与公开读取**：`/`（首页聚合与置顶轮播）、`/n/[slug]`（版块详情与交易筛选）、`/t/[publicId]`（帖子详情与线性楼层）、`/u/[username]`（个人主页及历史别名 308 跳转）、`/merchants/[slug]`（商家公开主页与信誉）、`/search`、`/legal/*`、`/about`、`/help`。
- **认证与配置入口**：`/setup`、`/login`、`/register`、`/oauth/consent`、`/reset-password`、`/verify-email`、`/verify-email-change`、`/settings`、`/settings/notifications/email`、`/email/unsubscribe`。
- **社区与交易工作区**：`/new`、`/notifications`、`/trade-intents`、`/transactions`、`/transactions/[publicId]`、`/merchants/new`、`/merchants/[slug]/manage`、`/moderation`、`/moderation/my-reports`。
- **后台管理入口**：`/admin/login`、`/admin?section={overview,users,community,merchants,trade,compliance,settings,audit}`、`/admin/updates`。
- **REST & SSE API（`/api/v1/*`）**：
  - 注册与授权：`POST /api/v1/auth/register`（强制校验注册法律政策同意）、`GET /api/v1/auth/github/{start,callback}`、`POST/DELETE /api/v1/auth/github/complete-signup`。
  - 实时流：`GET /api/v1/stream/community`（公开）、`GET /api/v1/notifications/stream`（私有）。
  - 置顶与讨论：`GET /api/v1/topics/pinned`、`GET /api/v1/topics?excludePinned=true`、`GET/PATCH /api/v1/moderation/topics/[publicId]`、`GET /api/v1/admin/pinned-topics`。
  - 品牌与基础设置：`GET /api/v1/branding`、`GET/PATCH/DELETE /api/v1/admin/branding/settings`、`POST/DELETE /api/v1/admin/branding/assets/[slot]`。

---

## 4. 本地开发与全量测试命令

```bash
pnpm install              # 安装锁文件依赖
docker compose -f docker-compose.test.yml up -d  # 启动隔离测试库 (55432) 与 Redis (56379)
pnpm db:migrate           # 执行测试库 Stage A + Stage B 迁移
pnpm i18n:check           # 校验简体中文基础词条完整性
pnpm typecheck            # TypeScript 严格检查
pnpm lint                 # ESLint（含 12 模块 DAG 与 React Compiler 规则）
pnpm build                # 构建 Next.js Standalone 生产产物与 dist/*.cjs
pnpm test                 # 全量 Vitest（单元 + 真实 PG/Redis 集成 + 真实 Next HTTP）
pnpm exec playwright test # 全量 Playwright 真实单/双浏览器 E2E 回归
```

> 所有测试严禁连接生产库，运行全量 HTTP / E2E 前请确保先执行 `pnpm build` 并清理 `redis_test` 限流/锁缓存。
