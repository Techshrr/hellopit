# HelloPit V2.0.0-rc.1 — 临时授权测试服务器全量实机验收与安全审计报告

- **项目仓库**：`Techshrr/hellopit`
- **验收分支**：`rc/v2.0.0-rc.1`（承接基线 `120e775` 及全站视觉设计、中文产品语言、邮件模板净化与 8 份完整法律草案专项整改）
- **验收环境**：临时授权云主机 `104.156.252.253`（域名 `https://staging.hellopit.com`，HTTPS 由 Caddy 自动签发 Let's Encrypt 证书终结）
- **发布状态结论**：**`READY WITH CONFIGURATION & LEGAL REVIEW GATES`（工程/安全/OAuth/Turnstile/DR/设计质量整改与 Staging 实机复测均已通过；8 份法律政策已交付完整中文草案，生产上线前仍须完成运营主体要素确认并经执业律师终审；严禁合并 `main`、严禁创建正式 Release/Tag、严禁部署生产环境）**
- **保密声明**：本报告已严格脱敏，不包含任何服务器登录凭证、数据库密码、Gmail SMTP 授权码、Cloudflare R2 访问密钥、GitHub OAuth Secret、Google OIDC 客户端密钥文件内容或 Cloudflare Turnstile Secret Key。

---

## 一、实机环境与基础架构核验

| 检查项 | 实测版本 / 规格 | 验证状态 |
| :--- | :--- | :--- |
| 宿主机操作系统 | Ubuntu 24.04.5 LTS（2 vCPU / 3.8 GiB RAM + 8 GiB Swap / 96 GiB 可用磁盘） | 已验证 |
| 容器运行时与编排 | Docker `29.10.2` + Docker Compose `v5.8.1`（项目名 `hellopit`） | 已验证 |
| 反向代理与 TLS | Caddy `v2.11.9`（`staging.hellopit.com` 自动 HTTPS + `flush_interval -1` SSE 透传 + HSTS 与条件安全头兜底） | 已验证 |
| 运行镜像与进程 | 同镜像 `hellopit:2.0.0-rc.1`，拆分为 `web`（Next.js Standalone）与 `worker`（BullMQ + Outbox）两独立进程 | 已验证 |
| 持久化依赖 | `postgres:17-alpine`（`127.0.0.1:5432`）、`redis:7-alpine --appendonly yes`（`127.0.0.1:6379`） | 已验证 |
| 迁移执行与健康探针 | 启动执行两阶段迁移（Stage A + Stage B `onlineSteps: 4`）；`/api/health` 返回 `200`（`version: "2.0.0-rc.1"`, `secretsHardened: true`, `allowlistConfigured: true`） | 已验证 |

---

## 二、整改项补强与本地隔离全量门禁复测

在历史基线 `cbb8903` 基础上，针对安全加固、OAuth 2.0/OIDC、Cloudflare Turnstile 真人校验、邮件模板矩阵及全站简体中文唯一产品语言完成了全面整改：

1. **Google OAuth 2.0 / OIDC 全栈接入**：新增 [google-oauth.ts](file:///D:/Project/www.hellopit.com/src/shared/adapters/google-oauth.ts)（支持 `openid email profile`、PKCE `S256`、`nonce` 校验、JWKS RS256/ES256 ID Token 验签与 `iss`/`aud`/`exp` 校验），打通 `/api/v1/auth/google/start`、`callback`、统一 `/api/v1/auth/oauth/complete-signup`、`/api/v1/auth/credentials/google` 及 `/login`、`/oauth/consent`、`/settings` 凭据绑定解绑全流程；新增 `account.oauth_google_bound` 与 `account.oauth_google_unbound` 安全通知模板。
2. **Cloudflare Turnstile 真组件与真实后端校验**：新增 [TurnstileWidget.tsx](file:///D:/Project/www.hellopit.com/src/components/auth/TurnstileWidget.tsx) 显式加载 `challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` 并在 `/register` 启用 `TURNSTILE_MODE=cloudflare` 真人校验。
3. **全局安全响应头硬化（Next.js + Caddy 双层）**：在 [next.config.ts](file:///D:/Project/www.hellopit.com/next.config.ts) 下发 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy: camera=(), microphone=(), geolocation=()` 并关闭 `poweredByHeader`；Caddy 层追加 `Strict-Transport-Security "max-age=31536000; includeSubDomains"` 及 `?` 条件安全头兜底，确保无重复响应头。
4. **全站简体中文唯一产品语言彻底收口**：扩充 [labels.ts](file:///D:/Project/www.hellopit.com/src/shared/copy/labels.ts) 字典，修复积分流水 `daily_checkin` / `checkin`、举报目标与类别、交易声明完成状态、在线更新检查/步骤日志及管理端 `Tab`/`Node` 默认审计文案等暴露点，并新增 [labels-zh-cn.unit.test.ts](file:///D:/Project/www.hellopit.com/tests/unit/labels-zh-cn.unit.test.ts)。
5. **本地冻结隔离验证结果**（隔离 Docker PG 17 / Redis 7 测试容器，`0` 跳过 / `0` 失败）：
   - 全量基线门禁（提交 `01f8518`）：`pnpm i18n:check`（48 键）、`pnpm typecheck`、`pnpm lint`、`pnpm build`、`pnpm test`（**98/98 测试文件、196/196 用例全部通过**）、`pnpm exec playwright test`（**19/19 E2E 用例全部通过**）。
   - 对比度与移动顶栏收口打磨（提交 `8aa4b89`）：已复跑 `pnpm i18n:check`、`pnpm typecheck`、`pnpm lint`、`pnpm build` 与单元测试全集 `tests/unit/`（**18/18 文件、65/65 用例全部通过**），并在 Staging 完成真实构建与复扫验证。

---

## 三、临时授权服务器全链路实机验收明细

### 3.1 安全响应头核验
对 `https://staging.hellopit.com/`、`/login`、`/register`、`/api/health` 执行 `HEAD` 请求核验：
- 均返回 `Strict-Transport-Security: max-age=31536000; includeSubDomains`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy: camera=(), microphone=(), geolocation=()`；
- 无重复同名安全头，且不返回 `X-Powered-By`。

### 3.2 Google OAuth 2.0/OIDC、GitHub OAuth 与 Cloudflare Turnstile 实机与真人验收
- **自动跳转核验**：
  - `GET /api/v1/auth/google/start` 返回 `302 Found`，跳转至 `https://accounts.google.com/o/oauth2/v2/auth`（`redirect_uri=https://staging.hellopit.com/api/v1/auth/google/callback`，含 `scope=openid email profile`、PKCE `S256`、`state`、`nonce` 及 `Secure; HttpOnly; SameSite=lax` Cookie）。
  - `GET /api/v1/auth/github/start` 返回 `302 Found`，跳转至 `https://github.com/login/oauth/authorize`（`redirect_uri=https://staging.hellopit.com/api/v1/auth/github/callback`，含 PKCE `S256`、`state` 及 `Secure; HttpOnly; SameSite=lax` Cookie）。
- **Turnstile 后端真实拒绝与前端只读渲染核验**：
  - `POST https://staging.hellopit.com/api/v1/auth/register` 提交无效 `turnstileToken` 经 Cloudflare `siteverify` 核验后真实拒绝，返回 `400 TURNSTILE_FAILED`（`人机验证未通过，请刷新后重试`）。
  - Playwright 只读访问 `/register` 正确加载 `[data-testid="turnstile-widget"]`、`challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` 与公开站点标识；`/login` 同时渲染「使用 GitHub 登录」与「使用 Google 登录」按钮，控制台零报错。
- **浏览器真人交互验收数据库落库实证（已脱敏）**：
  - 在 `/register` 真人完成 Cloudflare Turnstile 校验并通过邮箱验证创建账号 `huohailei`（`accounts.id = 4`, `public_id = m7b61y4uzxon`, `role = member`, `trust_level = 0`, `email_verified = true`）；
  - 真人完成 Google OAuth 与 GitHub OAuth 授权回调，Staging 数据库 `oauth_identities` 实测落库 2 条记录：
    - `id = 1`: `provider = google`, `account_id = 4` (`huohailei`), `provider_uid = 112278***`, `email = hu***@gmail.com`；
    - `id = 2`: `provider = github`, `account_id = 4` (`huohailei`), `provider_uid = 118724***`, `email = hu***@gmail.com`。

### 3.3 64 邮件模板矩阵全量渲染 + 真实 Gmail SMTP 实发与 RFC 8058 退订
- **64 模板全量渲染核验**：在 `hellopit-web-1` 容器内执行全量渲染检验（64 个唯一 `templateId`：57 `mandatory` + 7 `optional`，覆盖 65 项业务场景路由），`zh-CN` 与 `en` 共 **128 次渲染** 全部通过（无未解析 `{{...}}`、无 `undefined`、XSS `<script>` 自动转义、退订头严格区分 `mandatory` / `optional`）。
- **真实 Gmail SMTP 抽样实发**：经 `smtp.gmail.com:587` 向脱敏测试收件人 `al***@gmail.com` 实发 2 封抽样邮件均返回 `accepted: true`：
  1. `account.oauth_google_bound`（`mandatory`，`Message-ID: <dba9ad64-0224-437b-927a-8234b2532dc6@staging.hellopit.com>`）；
  2. `trade.progress_updated`（`trade_updates`，携带 `List-Unsubscribe`，`Message-ID: <7d37d9ce-55ec-4c1d-aa3c-61cbb4662cf7@staging.hellopit.com>`）。
- **既有 Gmail SMTP/IMAP 闭环与 Worker 异步投递**：Staging 累计产生 **20 封** Worker `outbox_b` 投递邮件均为 `status = 'sent'`；RFC 8058 `GET` 只读确认与 `POST` 一键退订实测通过。

### 3.4 全系统 5 维灾难恢复演练

| 演练维度 | 实测过程与量化依据 | 结论 |
| :--- | :--- | :--- |
| **1. PG 独立 R2 备份恢复** | `pg_dump -Fc` 生成 `290,234` 字节逻辑备份，经 `/opt/hellopit/backup.env` 上传至独立灾备桶 `bytemoot-backups`（`dr-drill/staging_20261216_153014.dump`）并重新下载，前后 SHA-256（`a89bfb39a24d51cc625b6b9f78a866817bc0389075d1e18d4fa709bd8514289a`）一致；恢复至隔离库 `hellopit_dr_restore` 后 8 张核心表行数（`accounts=3`、`topics=7`、`replies=4`、`media_assets=7`、`merchant_evidences=1`、`email_domain_allowlist=1`、`system_configs=4`、`email_deliveries=20`）与主库 100% 一致（已清理演练对象与临时库） | 已通过 |
| **2. `purge_tombstones` 墓碑回放** | 在隔离恢复库 `hellopit_dr_restore` 写入墓碑 `drtomb000001`（`target_type = topic`、`target_public_id = 2mje9d4m33pn`、`backup_replay_policy = rolling_backup_expiry_and_replay_purge`）并执行墓碑回放清理，目标贴残余 `0`、`topics` 由 `7` 降至 `6` 且墓碑留存；演练后已 `DROP DATABASE hellopit_dr_restore` 并清理 `/tmp` | 已通过 |
| **3. Redis `FLUSHALL` 清空自愈** | 执行 `redis-cli FLUSHALL` 使 `DBSIZE` 由 `131` 归 `0`；随后触发 `/api/health`、`GET /`、`GET /login`、`/api/v1/stream/community`（SSE 返回 `event: connected`）与登录请求，`DBSIZE` 自动重建回升（`site:branding:meta:v1`、`site:settings:v1` 等），`web`/`worker` 全程稳定 | 已通过 |
| **4. R2 公开媒体、品牌资产与 AES-256-GCM 敏件** | 公开桶 7 个 WebP 媒体全部可读且字节/魔数匹配；品牌资产 `/api/v1/branding/assets/logo_light?v=adf8b7e006f7` 返回 HTTP `200`（`188 B` PNG）；私有敏件 `private-evidence/fpy0skgf7ozo/etidna9hnc8q/44e5437240b4d6a5445a1d466909c9a4.enc` 原始字节非明文、SHA-256 严格匹配数据库、`aes-256-gcm` 解密还原 `209 B` 合法 PNG，且公开 Web 路径返回 `404` | 已通过 |
| **5. `docker compose down` 冷重建恢复** | 无 `-v` 执行 `docker compose -p hellopit down` 移除全部 4 个容器后再 `up -d` 启动：`postgres`、`redis`、`web`、`worker` 全部恢复健康，`/api/health` 返回 `200`，核心表行数 100% 保留，`pg_index.indisvalid = false` 计数为 `0` | 已通过 |

### 3.5 社区业务全链路与隔离在线更新演练（承接验证）
- 一次性 `/setup` 锁定与 `EMPTY_ALLOWLIST -> DENY` 门禁、RBAC 前后台隔离、移动端 `390px` 置顶轮播（零横向溢出）、双浏览器 HTTPS SSE 回复无损草稿及 `session.revoked` 即时断连均已实测通过；
- TL0 认证商家双轨发布与 `Trade Intent -> InProgress -> CompletionPending -> Completed -> 双盲互评` 全链路闭环实测通过；
- 宿主机隔离 `dist/updater.cjs` 已实测 SHA-256 篡改拦截（`failed`）、坏版本健康超时自动回滚（`rolled_back`）与在线增量升级（`succeeded`）并完整还原。

### 3.6 `/impeccable critique` 全站视觉架构重构、中文体验净化与 Staging 复测

在工程基线验收完成后，对全站执行了多轮双视角 `/impeccable critique` 审查并落地根本性结构重构：

1. **纯净中性视觉系统与 6 套独立页面布局壳层**：确立「纯净中性灰白 × 极简炭黑 + 克制交互蓝」（`--hp-text-muted: #596270`，对比度 `>= 5.5:1`），彻底清除任何外部参考站布局依赖；独立拆分为 `CommunityShell`、`ReadingShell`、`ProfileShell`、`WorkspaceShell`、`DocsShell` 与 `AdminShell`；用户空间严格区分为公开个人主页 `/u/[username]`、个人中心 `/center` 与 8 子页账号设置 `/settings/*`。
2. **关键交互缺陷清零与 Staging 脏数据清洗**：修复搜索框全局 `:focus-visible` 与输入环冲突（回归单层蓝环）、`DocsShell` 法律页页眉与正文等宽对齐并去除论坛导航条与五层套框、390px 已登录移动顶栏零挤压、Staging 清洗 `[Staging]` 测试帖及测试环境说明、上线自然开发者交流与交易内容，并保持 `huohailei` 账号绑定与登录凭据零改动。
3. **Impeccable Detector URL 最新复测（提交 `8aa4b89`，9 条 Staging 公开路由 × 双视口）**：
   - 桌面 `1440×900`：问题由最初 **29 条（21 Primary / 8 Advisory）** 降至 **1 条（1 Primary / 0 Advisory）**（仅剩帖子详情 SQL 代码块 `div.hp-code-block` 合理功能容器误报）；
   - 移动 `390×844`：问题由最初 **23 条（15 Primary / 8 Advisory）** 降至 **2 条（2 Primary / 0 Advisory）**（`div.hp-code-block` 与商家主页列表卡片）；
   - `low-contrast`（15→0）、`undersized-ui-text`（7→0）、`tiny-text`（3→0）、`flat-type-hierarchy`（1→0）、`side-tab` 全部 **100% 清零**。
4. **20 张全角色 `after_shots_v2/` 实机核验与双视角独立最终评审**：全部 20 个页面零横向溢出（`0/20`），`h1` 严格大于 `h2`；视角 A（41/50）与视角 B（44/50）独立交叉确认 **P0/P1 阻断项归零**，详情见 [19-impeccable-critique-and-remediation-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/19-impeccable-critique-and-remediation-report.md)。

---

## 四、生产上线前配置门禁与环境隔离声明

当前技术能力、安全性、可恢复性与真人 OAuth/Turnstile 交互均已验证闭环，但**正式上线生产环境前必须严格满足以下隔离与配置门禁**：

1. **HelloPit 生产独立 R2 三权隔离（禁止复用 Staging 桶与历史测试凭据）**：
   - Staging 当前因临时测试环境借用了 `S3_BUCKET=bytemoot`、`MERCHANT_EVIDENCE_S3_BUCKET=bytemoot` 及 `BACKUP_S3_BUCKET=bytemoot-backups`（`MEDIA_PUBLIC_BASE_URL=https://cdn.staging.hellopit.invalid`）；
   - 依据 [V2-DEPLOYMENT-AND-RUNBOOK.md](file:///D:/Project/www.hellopit.com/docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md) 与 [DEPLOYMENT-CONFIGURATION.md](file:///D:/Project/www.hellopit.com/docs/product/v2/DEPLOYMENT-CONFIGURATION.md)，生产环境**必须**配置 HelloPit 独立物理隔离桶：公开媒体桶 `hellopit-media`（配合独立 CDN Origin）、商家私有加密敏件桶 `hellopit-private-evidence`（禁止公网直访）与独立账号灾备桶 `hellopit-backups`。
2. **生产独立外部凭据与域名回调**：
   - 生产必须配置独立的 GitHub OAuth App、Google OAuth 2.0 客户端（绑定生产回调地址）、Cloudflare Turnstile Site/Secret Key、生产 SMTP/HTTP 邮件服务与高熵 KMS 派生密钥（`MERCHANT_IDENTITY_HMAC_KEY_V1`、`MERCHANT_EVIDENCE_ENCRYPTION_KEY`、`POSTGRES_PASSWORD`），严禁复用 Staging 凭据。
3. **Staging 资源清理与凭据轮换**：
   - 正式交付后按需回收临时主机 `104.156.252.253`，并清理/轮换 Staging 测试期间使用过的临时凭据。
