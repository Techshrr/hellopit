# HelloPit V2.0.0-rc.1 — 临时授权测试服务器全量实机验收与安全审计报告

- **项目仓库**：`Techshrr/hellopit`
- **验收分支**：`rc/v2.0.0-rc.1`
- **验收代码基线 Commit**：`cbb8903280541f37131bef91b442493073952377`
- **验收环境**：临时授权云主机 `104.156.252.253`（域名 `https://staging.hellopit.com`，HTTPS 由 Caddy 自动签发 Let's Encrypt 证书终结）
- **发布状态结论**：**`READY WITH CONFIGURATION GATES`（技术验收通过，按既定配置门禁等待正式上线审批；当前未合并 `main`、未创建正式 Release/Tag、未部署生产环境）**
- **保密声明**：本报告已严格脱敏，不包含任何服务器登录凭证、数据库密码、Gmail SMTP 授权码、Cloudflare R2 访问密钥、GitHub OAuth Secret/Token 或 Google OIDC 客户端密钥文件原始内容。

---

## 一、实机环境与基础架构核验

| 检查项 | 实测版本 / 规格 | 验证状态 |
| :--- | :--- | :--- |
| 宿主机操作系统 | Ubuntu 24.04.5 LTS（2 vCPU / 3.8 GiB RAM + 8 GiB Swap / 96 GiB 可用磁盘） | 已验证 |
| 容器运行时与编排 | Docker `29.10.2` + Docker Compose `v5.8.1` | 已验证 |
| 反向代理与 TLS | Caddy `v2.11.9`（`staging.hellopit.com` 自动 HTTPS + `flush_interval -1` SSE 透传） | 已验证 |
| 运行镜像与进程 | 同镜像 `hellopit:2.0.0-rc.1`，拆分为 `web`（Next.js Standalone）与 `worker`（BullMQ + Outbox）两独立进程 | 已验证 |
| 持久化依赖 | `postgres:17-alpine`（`127.0.0.1:5432`）、`redis:7-alpine --appendonly yes`（`127.0.0.1:6379`） | 已验证 |
| 迁移执行与健康探针 | 启动执行两阶段迁移（Stage A + Stage B `onlineSteps: 4`）；`/api/health` 返回 `200`（`version: "2.0.0-rc.1"`, `secretsHardened: true`, `allowlistConfigured: true`） | 已验证 |

---

## 二、验收前补强项与本地冻结态全量回归（Commit `cbb8903`）

在上云实机部署前，完成了 3 项补强修正与本地完整隔离回归测试：

1. **注册法律条款服务端防绕过**：在 `POST /api/v1/auth/register` 强制要求阅读并同意全部 4 项注册作用域条款（`terms-of-service`、`acceptable-use-policy`、`privacy-policy`、`cookie-policy`），省略或设为 `false` 直接返回 `400 LEGAL_CONSENT_REQUIRED`；通过时写入全部 4 条 `legal_acceptances` 记录。
2. **GitHub OAuth 首次注册合规同意门禁**：已有绑定账号直接登录；首次 OAuth 注册通过前置校验后将临时挂起态存入 Redis（`oauth:pending_signup:<sha256>`，TTL 600 秒）并设置 `HttpOnly; SameSite=Lax` Cookie 重定向至 `/oauth/consent`，仅在用户勾选协议并提交 `POST /api/v1/auth/github/complete-signup` 后创建账号并落库 4 项同意记录。
3. **移动端（`390px`）置顶轮播增强**：保持零横向溢出（`scrollWidth <= clientWidth`），持续可见「暂停/继续轮播」按钮（带 `aria-pressed`）与手动切换控制，并支持 >= 36px 水平滑动手势切换。
4. **本地冻结态验证结果**（隔离 Docker PG/Redis 测试容器，`0` 跳过/`0` 失败）：
   - `pnpm i18n:check`：通过（48 个基础文案键校验通过）
   - `pnpm typecheck`：通过（0 错误）
   - `pnpm lint`：通过（0 错误，0 警告）
   - `pnpm build`：通过（耗时 1m33s）
   - `pnpm test`：**95/95 测试文件、185/185 用例全部通过**（耗时 506.94s）
   - `pnpm exec playwright test`：**19/19 E2E 用例全部通过**（耗时 1.2m）

---

## 三、临时授权服务器全链路实机验收明细

### 3.1 全新安装、受控初始化与管理后台启动
- **一次性 `/setup` 引导**：通过 `node dist/init-setup-token.cjs` 签发 60 分钟一次性初始化凭证，在真实 Chrome 浏览器访问 `https://staging.hellopit.com/setup` 完成首位超级管理员 `rc_staging_admin` 创建；随后再次访问 `/setup` 永久跳转至 `https://staging.hellopit.com/login`。
- **前后台登录隔离与重验证**：匿名访问 `/admin` 自动跳转 `/admin/login`；管理员登录下发带 `Secure; HttpOnly` 属性的会话 Cookie；调用 `POST /api/v1/auth/reauthenticate` 返回 `200`。
- **空白名单默认拒绝门禁**：初始化未加白名单时 `/api/health` 返回 `allowlistConfigured: false`；管理员添加 `gmail.com`（`201`）后切换为 `allowlistConfigured: true`。
- **后台治理与品牌热配置**：实测配置国家/地区策略（`CN`、`JP`、`US`）、分类/版块、积分规则（`200`）、上传 `logo_light` PNG（`201`）并保存网站品牌设置（`200`）。

### 3.2 真实 Gmail SMTP/IMAP、中央邮箱白名单与 RFC 8058 退订
- **中央邮箱域名白名单**：使用未在白名单的域名请求发码返回 `403 EMAIL_DOMAIN_NOT_ALLOWED`。
- **直接 API 注册防绕过**：调用 `POST /api/v1/auth/register` 省略协议同意字段返回 `400 LEGAL_CONSENT_REQUIRED`。
- **真实 Gmail SMTP + IMAP 闭环**：经 `smtp.gmail.com:587` 投递真实注册验证码至测试邮箱并由 `imap.gmail.com:993` 读取真实邮件（如验证码 `678673`）完成会员 `rc_member2` 与 `rc_member3` 浏览器端注册；核查数据库 `legal_acceptances` 表确认 `rc_member2` 完整存有全部 4 条 `registration` 法律同意记录。
- **Worker 异步发信核验**：Staging 数据库 `email_deliveries` 表实测累计产生 **20 封**由 Worker 消费 `outbox_b` 队列并通过 Gmail SMTP 发出的邮件（涵盖验证邮件、`community_activity`、`trade_updates`、`mandatory`），全部到达 `status = 'sent'`。
- **RFC 8058 一键退订与只读 GET 校验**：从 Gmail 收件箱真实邮件提取包含退订令牌的 `List-Unsubscribe` 链接：
  - `GET /email/unsubscribe?token=...` 返回 `200`（展示人工确认界面，不自动退订）；
  - `GET /api/v1/notifications/email/unsubscribe?token=...` 返回 `200`，响应字段 `unsubscribed: false`（确认严格只读）；
  - `POST /api/v1/notifications/email/unsubscribe?token=...`（`List-Unsubscribe=One-Click`）返回 `200` 与 `{"ok":true,"unsubscribed":true,"category":"trade_updates","alreadyUnsubscribed":false}`。

### 3.3 Cloudflare R2 公开媒体与 AES-256-GCM 私有敏件加密隔离
- **公开媒体托管（独立 R2 桶 `bytemoot`）**：通过 `POST /api/v1/media/images` 上传 PNG 返回 `201`，服务自动剥离元数据并重编码为 WebP（对象键 `images/2026/12/ahbus77jdnrn.webp`），通过 R2 S3 接口直读返回 `200`（86 字节）。
- **私有商家资质敏件 AES-256-GCM 密文验证**：实测认证商家申请上传敏件 `wp0pqtqg1pb2`（对象键 `private-evidence/fpy0skgf7ozo/etidna9hnc8q/*.enc`）：
  - 直接从 R2 读取该对象返回 `200`（209 字节），校验载荷为**非明文密文**（无 PNG 文件头与明文内容，仅含版本号、IV、AuthTag 与密文）；
  - 管理员带必填审计理由调用 `GET /api/v1/admin/merchant-evidences/wp0pqtqg1pb2?reason=...` 返回 `200`，校验解出载荷包含有效 PNG 文件魔数且写入不可篡改审计日志。

### 3.4 社区核心链路、移动端置顶轮播与双轨 HTTPS SSE
- **GitHub OAuth 端点实测**：访问 OAuth 发起接口正确返回 `302` 重定向至 `https://github.com/login/oauth/authorize`（携带生产 `client_id` 与 PKCE `code_challenge_method=S256`）；`/oauth/consent` 返回 `200`；未带同意直接调用 `/api/v1/auth/github/complete-signup` 返回 `400`。
- **RBAC 前后台隔离**：普通已验证会员 `rc_member2` 访问 `GET /api/v1/admin/configs` 返回 `403`，访问 `/admin` UI 被明确拦截（`NON_ADMIN_UI_BLOCKED: true`）。
- **社区发帖、签到与站内检索**：实测签到（`200`）、全站/版块置顶管理、帖子与回复创建及 PostgreSQL 全文搜索命中（`SEARCH_HIT_OK: true`）。
- **移动端 `390px` 置顶轮播**：实测置顶计数器切换正常（`beforeCounter: '3/3'` → `afterNextCounter: '1/3'`）、手动切换自动暂停（`pausedAfterNext: 'true'`）、点击暂停切换按钮后 `aria-pressed="false"` 且整页零横向溢出（`mobOverflow: false`）。
- **双浏览器 HTTPS SSE 公共实时推送**：`rc_member3` 发回复（`201`）后，`rc_member2` 浏览器标签页通过 `/api/v1/stream/community` 实时收到新回复横幅提醒；点击加载后新回复直接渲染，且正在输入的 `#reply-markdown` 回复草稿**零丢失**（`LIVE_SSE_REPLY_AND_DRAFT_PRESERVED: true`）。
- **私有 SSE `session.revoked` 即时断连**：
  - 仅撤销其他会话（`DELETE /api/v1/auth/sessions?scope=others`）返回 `200`（`revokedCount: 11`），被撤销会话随后的 `/api/v1/auth/me` 请求立即返回 `401`；
  - 撤销全部会话（`DELETE /api/v1/auth/sessions?scope=all`）返回 `200`（`revokedCount: 3`），另一浏览器端监听 `/api/v1/notifications/stream` 毫秒级收到 `session.revoked` 帧（`payload: {"reason":"revoked_signal"}`）并主动关闭流连接，随后会话访问 `/api/v1/auth/me` 返回 `401`。

### 3.5 TL0 认证商家双轨发布与轻量交易全闭环
- 刚注册的 TL0 会员 `rc_member3` 完成个人商家入驻与管理员审核通过后（商家编号 `fpy0skgf7ozo`，Slug `rc-staging-seller`），绕过个人 TL3 门槛以认证商家身份成功发布 `sell` 交易帖（`201`）；
- `rc_member2` 发起 `Trade Intent` -> 商家接受创建正式交易 `vh03ejot21f7`（`InProgress`）-> 联系方式按单笔交易受控披露与撤回 -> 双方追加 `Progress Update` -> 发起完成声明（`CompletionPending`）-> 对方确认完成（`Completed`，`200`）-> 双盲互评生效并于商家公开页 `/merchants/rc-staging-seller` 展示信誉汇总（`200`）。

### 3.6 独立 R2 备份桶（`bytemoot-backups`）备份与异库恢复演练
- 执行 `pg_dump -U hellopit -Fc hellopit` 生成自定义格式全量逻辑备份：**286,967 字节**，SHA-256 为 `86da2c90a0e684f1743d92d3d32eef847937a7aa5e4b41c36857a64b2182c803`；
- 通过隔离账号凭据（`/opt/hellopit/backup.env`）以 AWS SigV4 上传至独立备用 R2 桶 `bytemoot-backups`（`PUT 200`），回下载验证（`GET 200`）SHA-256 100% 一致；
- 创建临时库 `hellopit_restore_verify` 并执行 `pg_restore --no-owner --no-acl`，对核心业务表逐表校验行数，**100% 一致**：
  - `accounts`: `3` / `3`
  - `topics`: `7` / `7`
  - `replies`: `4` / `4`
  - `merchants`: `1` / `1`
  - `trade_transactions`: `2` / `2`
  - `legal_acceptances`: `8` / `8`
  - `email_deliveries`: `20` / `20`
  - `moderation_logs`: `32` / `32`
- 演练结束后已删除临时验证库 `hellopit_restore_verify`、本地临时文件和 R2 演练测试对象（`DELETE 204`）。

### 3.7 宿主机隔离 `hellopit-updater` 失败自动回滚与在线增量升级演练
使用真实打包产物 `/app/dist/updater.cjs` 与临时 Ed25519 密钥环（演练结束已全部销毁），依次完成以下三项真机演练：

| 演练场景 | 工单编号 | 清单版本 / Seq | 实测终态 | 核心验证依据 |
| :--- | :--- | :--- | :--- | :--- |
| **演练 A：制品 SHA-256 篡改拦截** | `grawlheqho5l` | `2.0.0-rc.2-badsha` / `101` | `failed` | 校验阶段检测实际 SHA-256 与清单不匹配（`checksumVerified: false`），直接中止；维护模式未开启；线上版本保持 `2.0.0-rc.1`，服务零中断 |
| **演练 B：损坏候选镜像健康检查超时回滚** | `bbjfpawwgrt5` | `2.0.0-rc.2-badhealth2` / `103` | `rolled_back` | 镜像（`/app/server.js` 故意不监听 3000 端口）完成备份（`hellopit_pre_update_bbjfpawwgrt5.dump`）、`docker load` 载入与 `migrate.cjs` 迁移后，在 `health_checking` 触发 25s 超时异常，自动触发 `rollback_succeeded`：还原 `.env` 为 `2.0.0-rc.1`、回切 `web`/`worker` 容器并关闭维护模式，公网 `/api/health` 自动恢复 `200` |
| **演练 C：在线增量升级** | `x0k4oh83hbkh` | `2.0.0-rc.2-staging` / `104` | `succeeded` | 生成 `290,444` 字节升级前库备份，自动导入镜像、迁移并重启，公网 `/api/health` 返回 `200`（`version: "2.0.0-rc.2-staging"`），首页、`/api/v1/topics?tab=tech` 与 `/merchants/rc-staging-seller` 均为 `200`，业务数据完整 |

- **演练后清理恢复验证**：已停止宿主机 `updater.cjs`，清除临时签名公钥与测试清单地址，还原干净 `.env` 并恢复 `web` 与 `worker` 至 `hellopit:2.0.0-rc.1`；删除全部临时演练镜像、密钥、`/var/www/hellopit-updates` 与 Caddy `/_staging-updates/*` 配置并重载 Caddy；最终核验 `https://staging.hellopit.com/api/health` 返回 `200`（`version: "2.0.0-rc.1"`，`secretsHardened: true`，`allowlistConfigured: true`），`/` 与 `/merchants/rc-staging-seller` 返回 `200`，`/_staging-updates/manifest.json` 返回 `404`。

---

## 四、安全审计与改进说明

1. **网络与端口收敛**：UFW 仅开放 `22` / `80` / `443`；容器 `postgres`（`5432`）、`redis`（`6379`）、`web`（`3000`）全部仅绑定 `127.0.0.1`，外部端口探测均为过滤超时。
2. **会话与接口响应头实测**：`/api/v1/auth/me` 返回 `Cache-Control: private, no-store, no-cache, must-revalidate`、`Pragma: no-cache` 且无 `X-Powered-By` 泄露。
3. **审计发现与运维固化**：
   - 实测全局 JSON/SSR 路由默认未在框架层下发 `X-Content-Type-Options: nosniff`、`X-Frame-Options`、`Referrer-Policy` 与 `Strict-Transport-Security`（二进制敏件/品牌上传等专用响应已单独携带）。已同步更新 [DEPLOYMENT-AND-ENVIRONMENT.md](file:///D:/Project/www.hellopit.com/docs/ops/DEPLOYMENT-AND-ENVIRONMENT.md) 与 [V2-DEPLOYMENT-AND-RUNBOOK.md](file:///D:/Project/www.hellopit.com/docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md)，强制生产反向代理（Caddy/Nginx）统一追加安全响应头及 `flush_interval -1`；
   - `.env` 中含 `<...>` 字符的 `MAIL_FROM` 必须使用双引号包裹以兼容 shell/systemd 解析，已同步修正 [.env.example](file:///D:/Project/www.hellopit.com/.env.example)。

---

## 五、未验证项与范围/门禁边界说明（严禁混淆）

以下能力未在本次 Staging 环境中端到端触发，原因明确如下：

1. **Google OIDC 登录（超出 V2 既定范围）**：依据 V2 产品冻结基线（Q18 与 ADR-0004）及“不再进行功能扩张”要求，HelloPit V2 登录体系仅涵盖邮箱密码（Argon2id）与 GitHub OAuth 双轨登录，未实现 Google OIDC；用户提供的 Google OIDC 客户端 JSON 凭证文件**未被读取写入仓库，也未部署至任何服务器**。
2. **Cloudflare Turnstile 生产模式（配置门禁）**：本次临时测试未下发正式 Turnstile `Site Key / Secret Key`，Staging 环境以 `TURNSTILE_MODE=fake` 运行；正式上线前必须在生产环境注入真实密钥并将 `TURNSTILE_MODE` 切换为 `cloudflare`。
3. **GitHub OAuth 真人浏览器交互授权回调**：Staging 上已验证真实生产 `client_id` 发起跳转（`302` + PKCE `S256`）、`/oauth/consent` 渲染（`200`）及未同意直接提交拦截（`400`），但因自动化脚本无 GitHub 账号密码与 2FA 设备交互授权，完整 OAuth 回调兑换与入库闭环通过本地完整 HTTP/集成测试与 Staging 跳转实测联合互证。
4. **宿主机 `updater.cjs` 本地连接说明**：`dist/updater.cjs` 在宿主机直接启动时需将自身进程环境变量中的 `DATABASE_URL` / `REDIS_URL` 指向宿主机 `127.0.0.1:5432/6379`（不改写 `.env` 文件中供容器内网使用的 `postgres`/`redis` 主机名）。已在运维手册中补充对应 `systemd` / 包装脚本说明。
