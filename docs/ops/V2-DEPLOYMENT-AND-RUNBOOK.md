# HelloPit V2 生产部署、升级、备份与回滚运维手册（Runbook）

> **适用基线**：HelloPit V2（Next.js App Router Standalone + TypeScript + PostgreSQL 17 + Drizzle ORM + Redis 7 + BullMQ）
> **安全红线**：严禁在代码库、容器镜像层、日志或版本控制中写入真实密钥或凭证；严禁绕过 `EMPTY_ALLOWLIST -> DENY` 或未经法务/产品审批擅自开放生产地区能力。

---

## 1. 进程架构与同镜像双进程拓扑

依据 `Dockerfile` 与 `docker-compose.yml`，HelloPit V2 采用**同仓库、同 Docker 镜像、独立双进程**的自托管 Modular Monolith 架构：

1. **Web 服务进程（`web`）**
   - 镜像与网络：`image: ${HELLOPIT_IMAGE_REPO:-hellopit}:${HELLOPIT_APP_VERSION:-2.0.0-rc.1}`，读取 `.env` 并覆盖容器内网连接；默认绑定 `${WEB_BIND_HOST:-127.0.0.1}:${WEB_PORT:-3000}:3000` 交由 Caddy / Nginx 等反向代理终结 TLS，禁止裸露数据库与缓存端口至公网。
   - 启动命令：`sh -c "node dist/migrate.cjs && exec node server.js"`
   - 监听端口：`PORT=3000`（`HOSTNAME="0.0.0.0"`），承载 Next.js SSR / Server Components、REST API（`/api/v1/*`）与双轨 SSE 实时流（公开 `/api/v1/stream/community` 与私有 `/api/v1/notifications/stream`）。
   - 容器健康检查：`GET http://127.0.0.1:3000/api/health`，停机宽限期 `stop_grace_period: 15s`。
2. **后台异步 Worker 进程（`worker`）**
   - 启动命令：`sh -c "node dist/migrate.cjs && exec node dist/worker.cjs"`
   - 职责：Outbox 邮件与通知事件可靠投递、BullMQ 队列消费与指数退避重试、置顶帖到期清理（5 分钟周期）、双盲评价到期自动公开、Trade Intent 自动过期、完成确认超时退回 `InProgress`、交易长期无活动自动过期、`Trade Topic` 30 天无新回复过期、商家认证到期提醒与失效联动、Trust Level 自动评估与热门分重算、孤儿媒体清理与隐私导出任务。
   - 停机宽限期：`stop_grace_period: 15s`。
3. **内置独立运维与隔离更新组件（打包于镜像 `/app/dist/`）**
   - `node dist/migrate.cjs`：两阶段 PostgreSQL 迁移执行器（对应开发态 `pnpm db:migrate`）。
   - `node dist/init-setup-token.cjs`：首位 Super Admin 一次性初始化凭证签发工具（对应开发态 `pnpm db:init-setup-token`）。
   - `node dist/updater.cjs`：独立特权在线更新守护进程（建议运行于宿主机隔离 `systemd` 服务，在进程环境中将 `DATABASE_URL`/`REDIS_URL` 覆盖为宿主机 `127.0.0.1:5432`/`127.0.0.1:6379`，不要修改 `.env` 文件内的 `postgres`/`redis` 容器主机名，避免容器内迁移与服务启动失败）。
   - `node dist/bootstrap-allowlist.cjs`：**紧急运维恢复工具**（仅限灾难恢复，不再作为正常安装流程）。

### 1.1 反向代理、SSE 与 `.env` Shell 兼容要点
- **包含尖括号的 `MAIL_FROM` 务必加双引号**：如 `MAIL_FROM="HelloPit <noreply@example.com>"`，防止 bash / systemd 读取或 `source .env` 时把 `<...>` 误解析为输入重定向。
- **反代 SSE 禁缓冲与安全头**：应用层 `next.config.ts` 已全局下发 `X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy` 与 `Permissions-Policy`（并禁用 `X-Powered-By`）；Caddy 生产配置统一补充 `flush_interval -1`（SSE 禁缓冲）与 `Strict-Transport-Security`：
  ```caddyfile
  community.example.com {
    encode zstd gzip
    header {
      Strict-Transport-Security "max-age=31536000; includeSubDomains"
      -Server
    }
    reverse_proxy 127.0.0.1:3000 {
      flush_interval -1
    }
  }
  ```
4. **有状态基础设施（均仅监听 `127.0.0.1`）**
   - `postgres:17-alpine`（`127.0.0.1:5432`）：持久化卷 `hellopit_pg_data`（`/var/lib/postgresql/data`）。
   - `redis:7-alpine`（`127.0.0.1:6379`）：开启 AOF（`redis-server --appendonly yes`），持久化卷 `hellopit_redis_data`（`/data`）。

---

## 2. 生产环境变量与密钥隔离规范

以下配置项对应 `src/shared/env.ts` 与 `docs/product/v2/DEPLOYMENT-CONFIGURATION.md`：

### 2.1 核心运行与安全变量（生产必填）
- `NODE_ENV=production`
- `APP_URL`：公网规范访问地址（例如 `https://community.example.com`），用于生成邮件链接、OAuth 回调与退订链接。
- `AUTH_COOKIE_SECURE=true`：生产 HTTPS 环境下强制开启 Cookie `Secure` 标记。
- `DATABASE_URL` & `REDIS_URL`：指向隔离的生产 PostgreSQL 17 与 Redis 7 实例；CI/测试严禁连接生产库。
- `MIGRATION_LOCK_TIMEOUT_MS`（建议 `10000`，允许范围 `1..300000`）：阶段 A 事务锁等待上限，超时立即快速失败并回滚事务，避免长时间阻塞线上读写。

### 2.2 高敏感密钥与轮换 SOP（严禁入库或进入构建镜像）
- **自然人去重 HMAC 密钥环（个人商家 1:1 去重）**
  - `MERCHANT_IDENTITY_HMAC_KEY_VERSION`（整数 `1..10`）：当前写入所使用的生效版本。
  - `MERCHANT_IDENTITY_HMAC_KEY_V1` / `MERCHANT_IDENTITY_HMAC_KEY_V2`（>= 16 字符以上高熵随机密钥，生产须由 KMS / Secrets Manager 注入）：
    1. 轮换时先注入新版本密钥（如 `MERCHANT_IDENTITY_HMAC_KEY_V2`），保留 `MERCHANT_IDENTITY_HMAC_KEY_V1` 只读查重；
    2. 验证滚动重启就绪后，将 `MERCHANT_IDENTITY_HMAC_KEY_VERSION` 切换至 `2`；
    3. 按数据留存合规窗口保留旧版本密钥以支持历史自然人主体查重，直至完成全量合规核销。
- **商家认证私有敏件与 HelloPit 独立 R2 桶三权隔离**
  - `MERCHANT_EVIDENCE_ENCRYPTION_KEY`（AES-256-GCM 密钥，严禁使用默认值 `hellopit-dev-evidence-aes256-key-do-not-use-in-prod`）
  - **HelloPit 生产独立桶规范**（严禁在生产复用 Staging 临时借用的历史桶及凭证）：
    - 公开媒体附件：`S3_BUCKET=hellopit-media`（配独立 CDN Origin `MEDIA_PUBLIC_BASE_URL` 与只写/只读对应目录最小权限访问密钥）；
    - 商家私有加密敏件：`MERCHANT_EVIDENCE_S3_BUCKET=hellopit-private-evidence`（独立私有桶，严禁公开访问）；
    - 数据库异地灾备：使用独立账号的 HelloPit 专属灾备桶（如 `hellopit-backups`）及独立凭据。
- **外部适配器配置（生产禁止留置 `fake`）**
  - 人机校验：`TURNSTILE_MODE=cloudflare`、`TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET_KEY`
  - GitHub OAuth：`GITHUB_OAUTH_MODE=github`、`GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`（回调 `${APP_URL}/api/v1/auth/github/callback`）
  - Google OAuth 2.0 / OIDC：`GOOGLE_OAUTH_MODE=google`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`（回调 `${APP_URL}/api/v1/auth/google/callback`）
  - 邮件投递：`MAIL_TRANSPORT=smtp`（配 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`SMTP_SECURE`、`MAIL_EHLO_DOMAIN`）或 `MAIL_TRANSPORT=http`（配 `MAIL_HTTP_ENDPOINT`、`MAIL_HTTP_API_KEY`），并明确配置双引号包裹的 `MAIL_FROM`
  - 媒体存储：`MEDIA_STORAGE_MODE=s3`、`S3_ENDPOINT`、`S3_REGION`、`S3_BUCKET`、`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`、`MEDIA_PUBLIC_BASE_URL`
- **中文站内检索分词**
  - `SEARCH_PG_TS_CONFIG`（默认 `simple`，安装扩展后可平滑设为 `zhparser` 或 `pg_jieba`）。

---

## 3. 两阶段零停机数据库迁移机制

`node dist/migrate.cjs`（源码 `src/shared/db/migrate.ts`）确保 `web` 与 `worker` 多实例并发启动时严格安全串行：

1. **防死锁全局咨询锁（`MIGRATION_ADVISORY_LOCK_ID = 88420191`）**
   - 通过非阻塞 `SELECT pg_try_advisory_lock(88420191)` 在 Node 侧退避轮询抢锁；等待方不开启空闲 PostgreSQL 事务，从而避免阻塞阶段 B 的 `CREATE INDEX CONCURRENTLY`。
2. **阶段 A（Drizzle 事务段）**
   - 在单事务内先执行 `SET LOCAL lock_timeout = '<MIGRATION_LOCK_TIMEOUT_MS>ms'`，按序应用 `drizzle/0000`–`0037`（含 `0037_account_avatar.sql` 头像二进制表及 `accounts.avatar_url`）；若锁等待超时或 SQL 报错，事务完整回滚且 `migrate.cjs` 以非零退出码退出，**阻止应用在损坏结构上启动**。
3. **阶段 B（非事务在线维护段）**
   - 阶段 A 提交后，在 autocommit 连接上执行在线操作（例如 `CREATE INDEX CONCURRENTLY topics_merchant_created_idx` 与 `ALTER TABLE topics VALIDATE CONSTRAINT topics_author_party_consistency_chk`）。
   - 若历史阶段 B 曾中断并留下 `indisvalid = false` 的无效索引，下一次启动 `runMigrationsWithLock` 会自动检测、`DROP INDEX CONCURRENTLY IF EXISTS` 清理并重新完成创建与校验，确保零人工干预自愈。

---

## 4. 安装后受控初始化与上线强阻断门禁

全新空库下 `email_domain_allowlist` 与 `jurisdiction_policies` 默认均为空，系统安全处于 **`EMPTY_ALLOWLIST -> DENY`** 与全地区商家受限拒绝状态（严禁在代码或镜像中加入绕过开关，且安装阶段**不要求提前配置普通用户白名单**）。

### 4.1 首次上线标准操作顺序
1. **接入层隔离**：在反向代理 / 负载均衡保持维护状态，暂不放行公网流量。
2. **执行迁移与服务就绪**：启动 `postgres`、`redis`、`web`、`worker`，确认双方日志均输出 `Database migrations (Stage A + Stage B) completed successfully`（包含 `0000`–`0037`）。
3. **验证探针初始态**：请求内部健康探针：
   ```bash
   curl -s http://127.0.0.1:3000/api/health
   # 预期：allowlistConfigured=false, checks.emailAllowlist="empty_default_deny", secretsHardened=true
   ```
4. **签发一次性 Setup Token 并创建首位 Super Admin**：
   ```bash
   docker compose exec -T web node dist/init-setup-token.cjs --actor "<ops-operator>" --ttl-minutes 60
   ```
   浏览器访问 `/setup` 粘贴该一次性凭证，设置管理员用户名与高强度密码（>= 10 位）。凭证消费后立即作废。
5. **管理员登录后台配置中央邮箱域名白名单**：
   - 前往 `/admin/login` 使用刚刚创建的**管理员用户名 + 密码**登录，进入 `/admin`；
   - 在顶部完成「密码重验证」，在「系统设置」单条或批量添加经审批的允许邮箱域名；
   - 再次调用 `/api/health` 确认 `allowlistConfigured: true`、`checks.emailAllowlist: "configured"`。
6. **完成合规准入配置后放行公网流量**（详尽操作参见 [ADMIN-OPERATIONS-GUIDE.md](./ADMIN-OPERATIONS-GUIDE.md) 与 [DEPLOYMENT-CONFIGURATION.md](../product/v2/DEPLOYMENT-CONFIGURATION.md)）。

### 4.2 日常防误删与紧急自救工具
- Admin 删除白名单域名时若会导致可用域清零或使依赖外域的非引导 Admin 失去合法邮箱域，系统强制拦截并返回 `409 ALLOWLIST_CANNOT_BE_EMPTIED`。
- 如因极端灾难导致无管理员可登录且白名单全空，仅可通过服务器 SSH 执行紧急运维恢复命令 `node dist/bootstrap-allowlist.cjs --domains "..." --actor "..." --reason "<incident-id>"` 并记入 `email_domain_allowlist_audits`。

### 4.3 常见故障排查与专项手册索引
- **环境变量完整参考**：[ENV-AND-CONFIG-REFERENCE.md](./ENV-AND-CONFIG-REFERENCE.md)
- **后台设置、白名单、SMTP 与 S3 操作**：[ADMIN-OPERATIONS-GUIDE.md](./ADMIN-OPERATIONS-GUIDE.md)
- **在线更新中心、Ed25519 协议与失败回滚**：[ONLINE-UPDATE-SYSTEM.md](./ONLINE-UPDATE-SYSTEM.md)
- **版本发布、制品校验与维护周期**：[RELEASE-AND-LIFECYCLE.md](./RELEASE-AND-LIFECYCLE.md)
- **快查排障**：
  - `/api/health` 返回 `secretsHardened: false`：检查 `MERCHANT_IDENTITY_HMAC_KEY_V1` 与 `MERCHANT_EVIDENCE_ENCRYPTION_KEY` 是否仍为默认开发字符串；
  - `node dist/migrate.cjs` 锁超时（55P03）：排查长事务或调大 `MIGRATION_LOCK_TIMEOUT_MS` 后重跑自动续接 Stage B 自愈。

---

## 5. 备份、恢复与安全应用回滚 SOP

### 5.1 升级前备份
```bash
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-hellopit}" -Fc "${POSTGRES_DB:-hellopit}" > "hellopit_pre_upgrade_$(date +%Y%m%d_%H%M%S).dump"
```
- `pg_dump -Fc` 备份同时完整包含用户自定义头像（`account_avatars` 256×256 WebP）与网站基础信息/品牌配置（`system_configs`），恢复后自动字节级一致。
- `purge_tombstones` 表记录了依法物理清除对象的定位墓碑与备份重放策略。若发生故障需从历史备份恢复快照，恢复库后必须立即回放未过期的 `purge_tombstones` 清除规则，防止已法定删除的数据在恢复后重现。

### 5.2 应用版本安全回滚策略
- V2 迁移设计严格保持**前向兼容窗口**：新增 V2 列均提供安全默认值或允许 NULL（`accounts.locale = 'zh-CN'`、`accounts.time_zone = 'UTC'`、`topics.author_party_type = 'member'` 等），核心 V1 表结构保持兼容。
- **若 V2 新应用镜像出现严重线上异常**：
  1. 立即将 `web` 与 `worker` 回退至上一个已验证的稳定镜像版本；
  2. **严禁直接运行破坏性的 `DROP TABLE` / `DROP COLUMN` 人工降级脚本**，避免丢失新产生的数据或破坏生产锁表。经 `v2-t20-upgrade-rollback-drill.integration.test.ts` 验证，仅含 V1 列清单的旧版 `INSERT` 在升级后的 V2 Schema 上可正常运行；
  3. 仅当需要完全恢复至纯 V1 空结构态时，方可配合停服窗口使用升级前 `pg_dump` 逻辑备份恢复。

---

## 6. 优雅停机与监控观测指标

1. **SIGTERM 优雅停机（`ShutdownCoordinator`）**
   - 当执行 `docker compose stop web worker` 或滚动升级发送 `SIGTERM` 时，Worker 按序注销清理：
     `outbox-poller` -> `bullmq-worker` -> `queue-client` -> `postgres` -> `redis`，记录 `Starting graceful shutdown` 与各 Hook 完成日志，防止任务半途中断或 Redis/PG 连接泄漏。
2. **核心监控项**
   - `GET /api/health` HTTP `200` 且 `postgres === "ok"`、`redis === "ok"`、`allowlistConfigured === true`；
   - `outbox_events` 积压量与死信数量、`email_deliveries` `blocked_allowlist` / `suppressed` / 退信率；
   - `worker` 容器心跳与定时调度执行日志；
   - 数据库 `pg_index.indisvalid = false` 告警巡检（正常预期永远为 `0`）。
