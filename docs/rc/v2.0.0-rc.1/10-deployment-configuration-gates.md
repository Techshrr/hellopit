# 10 — 部署配置门禁与生产上线核销清单（`v2.0.0-rc.1`）

> **核心结论**：HelloPit V2 工程代码、数据库迁移、安全防护与容器隔离运维基线已达到候选发布标准，但严格遵循 [DEPLOYMENT-CONFIGURATION.md](file:///D:/Project/www.hellopit.com/docs/product/v2/DEPLOYMENT-CONFIGURATION.md) 红线——**源码与默认迁移内未硬编码任何未审批的业务数值、邮箱域名、国家地区清单、法务正文或真实第三方密钥**。生产环境在开放公网流量前，必须先逐项完成以下配置门禁与外部服务接入核销。

---

## 一、Staging 测试环境临时配置说明（严禁直接照搬至生产）

为在 `https://staging.hellopit.com` 上完成全链路功能与安全验收，本次临时测试环境写入了以下**仅限 Staging 测试用途**的配置项，生产部署时必须以独立安全密钥和经法务/产品审批的真实配置替代：

| 配置类别 | Staging 临时取值 | 生产处置要求 |
| :--- | :--- | :--- |
| 邮箱域名白名单 | `staging.hellopit.com`、`example.com`（曾短暂加入/移除 `temp-remove.example` 验证拦截） | 生产初始化时仅导入经审批的真实允许域名 |
| 地区准入开关 (`jurisdiction_policies`) | 启用 `JP`、`US`；禁用 `AQ`（用于负向门禁验证） | 由法务与运营按实际开放市场审批配置（含真实 `minimumAge` 与 `privacyRequestSlaDays`） |
| 8 份法律政策正文 | 含全量 8 类 slug 的测试版正文（版本 `1.0.0-staging` / `2.0.0-rc-drill`） | **强阻断**：必须由执业法务审定正式 `zh-CN` 及 `en` 正文并不可变发布 |
| 积分策略 (`engagement.credit_policy`) | Staging 通过 Admin API 临时写入测试策略以完成 V1 签到/点赞账本闭环（未配置前正确返回 `CREDIT_POLICY_NOT_CONFIGURED`） | 由产品负责人最终批准正式积分数值、每日上限与 TL0–TL7 晋升矩阵后通过 `/admin` 录入 |
| 邮件 / 存储 / 人机 / OAuth 适配器 | 自托管 `Mailpit`（真实 SMTP MIME 投递）、自托管 `RustFS`（S3 兼容双桶）、测试密钥与测试态适配器 | 见下节「外部第三方与生产凭证门禁」 |
| 在线更新公钥 | 测试用 Ed25519 公私钥对（`keyId: staging-ed25519-v1`） | 生产环境替换为官方离线冷存储私钥对应的公钥 PEM |

---

## 二、生产上线强阻断配置门禁（Release Blockers）

### 2.1 初始化与基础安全门禁
1. **生产高敏密钥注入**：在 `.env` 或密钥管理服务中注入高熵独立随机值：
   - `SESSION_SECRET` / `CSRF_SECRET` / `OAUTH_STATE_SECRET`；
   - `MERCHANT_IDENTITY_HMAC_KEY_V1`（256-bit+，禁止使用开发占位串，已由 `/api/health` 的 `secretsHardened: true` 守卫）；
   - `MERCHANT_EVIDENCE_ENCRYPTION_KEY`（独立于 HMAC 密钥与数据库凭据）；
   - 验证 `GET /api/health` 返回 `secrets: "hardened"` 与 `secretsHardened: true`。
2. **受控初始化与中央邮箱白名单**：
   - 保持 `EMPTY_ALLOWLIST -> DENY` 不妥协；
   - 执行 `node dist/migrate.cjs` 完成 35 份（`0000`–`0034`）迁移及 Stage B；
   - 运行 `node dist/init-setup-token.cjs` 签发一次性初始化 Token，通过 `https://<生产域名>/setup` 创建首位 `Super Admin`；
   - 管理员以用户名登录后经过重验证，在 `/admin#admin-email-allowlist` 添加首批允许邮箱域名，直到 `/api/health` 返回 `allowlistConfigured: true`。

### 2.2 法务与合规门禁（Legal & Privacy）
1. **8 份法律政策正式定稿与发布**：`Terms of Service`、`Privacy Policy`、`Acceptable Use Policy`、`Merchant Terms`、`Trade Disclaimer`、`IP / Copyright Policy`、`Content Reporting Policy`、`Cookie Policy` 须经执业律师结合目标法域审定，并在生产库按首版不可变发布。
2. **数据留存策略 (`legal.retention_rules`)**：配置认证证件原件、导出压缩包 TTL、终结交易联系方式留存及法定保留底线天数，并启动定时清理 Worker。
3. **地区准入表 (`jurisdiction_policies`)**：按实际开放市场配置 `individual_merchant_enabled`、`business_merchant_enabled`、`restricted_trade_kinds`、法定最低年龄与 `privacy_request_sla_days`。

### 2.3 运行时业务策略门禁（`system_configs`）
正式开放商业或社区积分前，须在管理后台写入经产品审批的非空策略（严禁前端或源码硬编码猜值）：
- `engagement.credit_policy` 与 `engagement.trust_level_policy`（TL0–TL7 晋升/降级阈值与每日上限）；
- `marketplace.intent_ttl_hours` & `intent_cooldown_policy`（意向有效期与冷却期）；
- `marketplace.completion_claim_ttl_hours` & `completion_reclaim_cooldown_minutes`；
- `marketplace.tx_inactivity_expire_days` & `tx_expire_reminder_days` & `marketplace.progress_update_policy`；
- `merchant.posting_rate_policy` & `merchant.max_businesses_per_member`；
- `marketplace.review_window_policy` & `review_anti_farm_policy`。

---

## 三、外部第三方服务生产接入校验状态

以下外部生产服务因测试环境仅使用自托管替代或隔离测试配置，在 RC 阶段状态显式标注为 **`NOT VERIFIED`**，上线前须由运维在生产凭证就绪后逐项验收：

| 外部服务 / 能力 | RC 阶段实际验证情况 | 生产上线前必填验收动作 |
| :--- | :--- | :--- |
| **Cloudflare Turnstile（生产人机校验）** | **NOT VERIFIED**（Staging 未接入真实 Cloudflare Site Key / Secret Key） | 注入生产 `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`，置 `TURNSTILE_MODE=cloudflare` 并实测注册/登录拦截与放行 |
| **GitHub OAuth（生产 OAuth App）** | **NOT VERIFIED**（未连接公网真实 GitHub OAuth 应用回调；仅本地 HTTP 集成测试验证 PKCE/State/防邮箱接管逻辑） | 申请生产 GitHub OAuth App，配置回调域名、`GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` 与 `GITHUB_OAUTH_MODE=github` |
| **公网邮件服务商与 ISP 投递信誉** | **NOT VERIFIED**（Staging 实测自托管 Mailpit SMTP + MIME + RFC 8058 全通；未测试向 Gmail/Outlook 等第三方公网邮箱投递） | 对接真实 SMTP/HTTP 发信商，完成 DNS **SPF / DKIM / DMARC** 记录配置与退信/投诉 Webhook 联调 |
| **生产 S3 隔离域名 CDN / CORS / KYC 外部厂商** | **NOT VERIFIED**（Staging 实测自托管 RustFS + Caddy `/_media/*` 沙箱代理与私有加密敏件桶读写） | 绑定与主站隔离的独立媒体域名，开启 TLS 与沙箱响应头，并接入真实 KYC/KYB 供应商密钥 |
