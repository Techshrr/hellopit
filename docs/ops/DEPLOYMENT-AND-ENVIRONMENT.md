# HelloPit 部署、容器编排、持久化与环境变量规范

> **完整运维运行手册**：[V2-DEPLOYMENT-AND-RUNBOOK.md](./V2-DEPLOYMENT-AND-RUNBOOK.md) · **完整变量对照表**：[ENV-AND-CONFIG-REFERENCE.md](./ENV-AND-CONFIG-REFERENCE.md)

---

## 1. 自托管架构与同镜像多进程模型

HelloPit 采用自托管 Docker 部署架构，不依赖 Serverless 平台专有特性，同一个生产镜像（`Dockerfile`，包含 `.next/standalone`、`.next/static`、`public` 静态资源、`dist/*` 与 `drizzle/` 迁移脚本）按职责启动多个协同组件：

1. **PostgreSQL 17（仅绑定 `127.0.0.1:5432`）**：存储全部核心业务关系数据、不可篡改审计与流水、全文搜索索引。
2. **Redis 7 (`--appendonly yes`，仅绑定 `127.0.0.1:6379`)**：有状态会话二级缓存、频控计数、BullMQ 队列、SSE Pub/Sub 广播与 900 秒近期环形回放缓冲。
3. **Web 进程（`web`，默认绑定 `127.0.0.1:3000` 交由反向代理 HTTPS 终结）**：镜像标签 `${HELLOPIT_IMAGE_REPO:-hellopit}:${HELLOPIT_APP_VERSION:-2.0.0-rc.1}`，读取 `.env` 并覆写容器内部 `DATABASE_URL` / `REDIS_URL`，执行 `node dist/migrate.cjs && exec node server.js`，对外提供 SSR、REST JSON API 与 SSE 实时流，零 Shell/Docker 宿主机特权。
4. **Worker 进程（`worker`）**：与 Web 共用版本化镜像及 `.env`，执行 `node dist/migrate.cjs && exec node dist/worker.cjs`，负责异步邮件投递、置顶过期扫描（5 分钟周期）、交易与意向定时过期、评价双盲到期公开、孤儿媒体清理与每日热榜重算。
5. **隔离升级守护进程（`dist/updater.cjs`）**：部署于独立特权守护进程或宿主机 `systemd` 服务。若运行在宿主机，需在守护进程内存中将 `DATABASE_URL` 与 `REDIS_URL` 分别指向宿主机映射回环端口（`127.0.0.1:5432` 与 `127.0.0.1:6379`），**切勿改写 `.env` 文件中供容器内网使用的 `postgres` / `redis` 主机名**；负责离线/在线镜像切换、`pg_dump` 备份与健康失败回滚。

### 1.1 生产反向代理参考（Caddy + SSE + HTTP 安全头）

为避免反向代理缓冲破坏双轨 SSE 实时推送并补齐统一浏览器安全响应头，生产反向代理需显式配置流式透传（`flush_interval -1`）与安全响应头：

```caddyfile
community.example.com {
  encode zstd gzip

  header {
    X-Content-Type-Options "nosniff"
    X-Frame-Options "DENY"
    Referrer-Policy "strict-origin-when-cross-origin"
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    -Server
  }

  reverse_proxy 127.0.0.1:3000 {
    flush_interval -1
  }
}
```

---

## 2. 有状态持久化卷与备份安全边界

- **数据库与缓存卷（`docker-compose.yml`）**：
  - `hellopit_pg_data:/var/lib/postgresql/data`
  - `hellopit_redis_data:/data`
- **对象存储与更新目录（生产 HelloPit 独立 R2 隔离规范）**：
  - 公开图片必须使用 HelloPit 独立 R2 存储桶（推荐 `hellopit-media`）、独立最小权限访问密钥及与主站隔离的 `MEDIA_PUBLIC_BASE_URL` 域名，严禁在生产环境复用历史测试桶或跨项目凭证；
  - 商家私有加密敏件必须独立设置 HelloPit 专用私有存储桶（推荐 `hellopit-private-evidence`）与独立强密钥 `MERCHANT_EVIDENCE_ENCRYPTION_KEY`；
  - 独立账号异地灾备必须使用 HelloPit 独立备份账号及专属灾备桶（推荐 `hellopit-backups`），与主业务媒体账号/凭证完全隔离；
  - 在线更新备份与制品暂存目录（`UPDATE_BACKUP_DIR` 默认 `/tmp/hellopit-backups`、`UPDATE_ARTIFACTS_DIR` 默认 `/tmp/hellopit-updates`）在生产环境建议挂载专用持久主机卷或备份磁盘。
- **网站基础设置与品牌资产持久化**：网站名称、标语、SEO 与五类品牌上传图统一持久化存储于 PostgreSQL `system_configs` 并经 Redis 二级缓存，重建或重部署应用容器不丢失网站配置。

---

## 3. 上线必检环境安全清单

| 检查项 | 生产要求 |
| :--- | :--- |
| `NODE_ENV` & `AUTH_COOKIE_SECURE` | 设为 `production` 与 `true`（HTTPS 环境） |
| `MERCHANT_IDENTITY_HMAC_KEY_V1` | 必须替换为 32+ 字节 KMS 随机密钥（禁留开发默认串） |
| `MERCHANT_EVIDENCE_ENCRYPTION_KEY` | 必须替换为独立高熵 AES-256 密钥（禁留开发默认串） |
| `TURNSTILE_MODE` / `GITHUB_OAUTH_MODE` / `GOOGLE_OAUTH_MODE` | 生产严禁保留 `fake`，按需设为 `cloudflare` / `github` / `google` 并配置回调地址 |
| `MAIL_TRANSPORT` & `MEDIA_STORAGE_MODE` | 生产分别配置为 `smtp`/`http` 与 `s3`，并配置 HelloPit 独立 R2 桶与最小权限凭据 |
| 安全响应头与 HSTS | 应用层 `next.config.ts` 全局下发 `nosniff`/`DENY`/`Referrer-Policy`/`Permissions-Policy`，反代层补全 `Strict-Transport-Security` |
| `/api/health` 诊断 | 确认 `postgres: "ok"`、`redis: "ok"`、`secretsHardened: true` 及允许域名配置就绪 |
