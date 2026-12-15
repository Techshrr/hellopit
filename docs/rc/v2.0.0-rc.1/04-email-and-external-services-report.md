# 04 — 邮件系统与外部第三方服务验收报告（`v2.0.0-rc.1`）

> **测试范围**：Staging 实机自托管 `Mailpit` 真实 SMTP 投递、PostgreSQL 中央邮箱域名白名单、63 业务场景 / 62 唯一集中模板目录、RFC 8058 一键免登退订协议、Worker 发送前三重复查（Pre-Send Gate）；以及 Cloudflare Turnstile、GitHub OAuth 与第三方公网邮件投递的诚实边界说明。

---

## 一、自托管 SMTP 真实投递与 MIME 结构验收（PASS）

在 `https://staging.hellopit.com` 上通过真实 Docker Compose 内的 `Mailpit`（`SMTP:1025` / `API:127.0.0.1:8025`）完整捕获并核验了真实发送的邮件原始报文：

| 验收项目 | 实测方式与样本 | 实测结果 |
| :--- | :--- | :---: |
| **路径 A 即时直发（含明文 Token）** | 6 名测试用户注册触发 `account.email_verification`（标题 `请验证您的 HelloPit 邮箱`，发件人 `no-reply@staging.hellopit.com`） | **PASS** |
| **MIME `multipart/alternative`** | 校验 `Content-Type` 同时包含 `text/html` 与 `text/plain` 双部分正文的真报文（`hasMultipartAlternative: true`, `hasHtmlAndText: true`） | **PASS** |
| **Token 零落库与防泄露** | 检查 `outbox_events` 与 `email_deliveries`，明文一次性 Token 仅存在于短暂内存渲染期；换绑邮箱触发双发安全告警与确认 | **PASS** |
| **路径 B Outbox + Worker 消费** | 触发 `community.topic_reply` 与通知事件，验证同事务写入 `outbox_events` 并由独立 `worker` 容器通过 BullMQ 消费并成功投递真实 SMTP | **PASS** |
| **集中式目录完整性（63 场景 / 62 模板）** | 本地全量单测与集成测试验证 `zh-CN` 默认且缺失回退机制、HTML 自动转义及零明文私密信息入正文约束 | **PASS** |

---

## 二、RFC 8058 一键退订与偏好中心验收（PASS）

1. **邮件头部校验**：在 `community.topic_reply` 等可选通知分类（`community_activity`、`trade_updates`）邮件中核验携带 `List-Unsubscribe` 与 `List-Unsubscribe-Post: List-Unsubscribe=One-Click`。
2. **GET 严格只读防邮件安全扫描预抓取**：向 `/email/unsubscribe?token=...` 与 `/api/v1/notifications/email/unsubscribe?token=...` 发起 `GET` 请求，均仅渲染确认页/状态信息，**不改变**数据库中用户的退订偏好。
3. **POST 无需登录一键退订**：无 Session Cookie 直接发起 `POST /api/v1/notifications/email/unsubscribe`，返回 `200` 并原子更新收件人 `email_preferences`；同场景再次退订保持幂等；后续排队任务被 Worker 拦截写入 `skipped_unsubscribed` 而非进 `dead_letter`。

---

## 三、中央邮箱域名白名单（Default Deny）实机验收（PASS）

1. **安装态空白名单默认拒绝**：`/api/health` 显示 `allowlistConfigured: false`、`emailAllowlist: "empty_default_deny"`；此时执行 `POST /api/v1/auth/register` 立即被拦截返回 **`403 EMAIL_DOMAIN_NOT_ALLOWED`**。
2. **后台重验证增删与即时生效**：Super Admin 通过密码重验证添加 `staging.hellopit.com` 与 `example.com` 后，健康检查即刻变为 `allowlistConfigured: true`；添加并验证 `temp-remove.example` 可注册后，将其从白名单移除，同域新注册/发信立即恢复 **`403 EMAIL_DOMAIN_NOT_ALLOWED`** 阻断。
3. **防删空与安全保护**：保留防删空守卫（`409 ALLOWLIST_CANNOT_BE_EMPTIED`）且所有错误响应不向未授权用户泄露完整允许域清单。

---

## 四、外部第三方生产服务诚实状态声明（`NOT VERIFIED`）

严格遵循「未实际连接与验证的能力绝不宣称通过」原则，以下外部第三方生产集成在本次 RC 阶段受限于无生产商业凭证及独立测试环境隔离要求，明确标为 **`NOT VERIFIED`**：

| 外部服务项 | 当前 Staging 替代态 | 状态 | 上线前必补动作 |
| :--- | :--- | :---: | :--- |
| **Cloudflare Turnstile（生产人机验证）** | 使用测试环境隔离适配器（未连通 `challenges.cloudflare.com` 生产 Siteverify） | **NOT VERIFIED** | 注入真实生产 Site Key / Secret Key，切换 `TURNSTILE_MODE=cloudflare` 并实测人机挑战 |
| **GitHub OAuth（真实公网 OAuth App）** | HTTP 测试覆盖 State/PKCE/禁自动接管逻辑；Staging 未挂接公网生产 GitHub OAuth Client | **NOT VERIFIED** | 注册生产 GitHub OAuth App、配置回调白名单与 `GITHUB_OAUTH_MODE=github` 后实机登录闭环 |
| **第三方公网邮箱投递与 SPF/DKIM/DMARC** | Staging 全程由同网络自托管 `Mailpit` 接收验证；未投递至 Gmail / Outlook / QQ 等外部公网 ISP | **NOT VERIFIED** | 配置生产发信域名 DNS 解析（`SPF`、`DKIM`、`DMARC`）与商业 SMTP/HTTP 通道后做真实公网收件箱与退信 Webhook 测试 |
| **生产 S3 独立域名 CDN 与 KYC/KYB 服务商** | Staging 由自托管 `RustFS` + Caddy `/_media/*` 沙箱代理与私有加密敏件桶验证；KYC 为测试流程 | **NOT VERIFIED** | 生产绑定独立隔离 `MEDIA_PUBLIC_BASE_URL` 域并接入实际选定的实名/企业核验供应商 |
