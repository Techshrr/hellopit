# HelloPit 环境变量与运行配置参考手册

> **源码唯一事实源**：[`src/shared/env.ts`](../../src/shared/env.ts) 与数据库 `system_configs` 表。
> **安全要求**：凡标记为 **机密（Secret）** 的配置项，仅可通过受控环境变量或 KMS/Docker Secrets 注入，严禁进入 Git、镜像层或日志。

---

## 一、核心基础设施环境变量

| 变量名 | 类型 | 默认值 | 生产必填 | 用途与安全要求 |
| :--- | :--- | :--- | :---: | :--- |
| `NODE_ENV` | `development \| test \| production` | `development` | **是** (`production`) | 控制日志、Cookie 安全默认态与构建行为 |
| `APP_URL` | URL | `http://localhost:3000` | **是** | 对外访问规范 URL（用于 CSRF Origin、OAuth 回调、邮件与退订链接） |
| `PORT` | 正整数 | `3000` | 否 | Web 服务 HTTP 监听端口 |
| `LOG_LEVEL` | `debug \| info \| warn \| error` | `info` | 否 | JSON 结构化日志级别 |
| `DATABASE_URL` | PostgreSQL URI | `postgresql://hellopit:hellopit@localhost:5432/hellopit` | **是** | 必须替换默认密码并仅允许内网连接 |
| `REDIS_URL` | Redis URI | `redis://localhost:6379` | **是** | 建议配置内网隔离与密码认证 |
| `MIGRATION_LOCK_TIMEOUT_MS` | `1..300000` | `10000` | 推荐 | 阶段 A 迁移事务锁等待上限（毫秒） |

---

## 二、认证、会话与第三方安全适配器

| 变量名 | 类型 | 默认值 | 生产必填 | 用途与安全要求 |
| :--- | :--- | :--- | :---: | :--- |
| `AUTH_COOKIE_NAME` | 非空字符串 | `hellopit_session` | 否 | 服务端有状态会话 Cookie 名（HttpOnly + SameSite=Lax） |
| `AUTH_COOKIE_SECURE` | `"true" \| "false"` | 未设（非 HTTPS 时自动降级） | **HTTPS 生产必填 `true`** | 强制 Cookie 仅通过 HTTPS 传输 |
| `SESSION_TTL_DAYS` | `1..90` | `14` | 否 | 会话有效期天数 |
| `EMAIL_TOKEN_TTL_MINUTES` | `5..1440` | `60` | 否 | 邮箱验证/换绑一次性 Token 有效期 |
| `PASSWORD_RESET_TTL_MINUTES` | `5..1440` | `30` | 否 | 密码重置一次性 Token 有效期 |
| `TURNSTILE_MODE` | `fake \| cloudflare` | `fake` | **生产必设为 `cloudflare`** | 注册与人机校验模式 |
| `TURNSTILE_SITE_KEY` | 字符串 | 无 | 当 mode=`cloudflare` 必填 | Cloudflare Turnstile 公钥 |
| `TURNSTILE_SECRET_KEY` | 字符串 (**Secret**) | 无 | 当 mode=`cloudflare` 必填 | Cloudflare Turnstile 密钥（严禁泄露） |
| `GITHUB_OAUTH_MODE` | `fake \| github` | `fake` | 若启用 GitHub 登录必填 `github` | GitHub OAuth 适配器模式 |
| `GITHUB_CLIENT_ID` | 字符串 | 无 | 当 mode=`github` 必填 | GitHub OAuth Client ID |
| `GITHUB_CLIENT_SECRET` | 字符串 (**Secret**) | 无 | 当 mode=`github` 必填 | GitHub OAuth Secret |
| `GITHUB_OAUTH_BASE_URL` | URL | `https://github.com` | 否 | GitHub OAuth 授权地址 |
| `GITHUB_API_BASE_URL` | URL | `https://api.github.com` | 否 | GitHub API 端点 |
| `GOOGLE_OAUTH_MODE` | `fake \| google` | `fake` | 若启用 Google 登录必填 `google` | Google OAuth 2.0 / OIDC 适配器模式 |
| `GOOGLE_CLIENT_ID` | 字符串 | 无 | 当 mode=`google` 必填 | Google OAuth Client ID |
| `GOOGLE_CLIENT_SECRET` | 字符串 (**Secret**) | 无 | 当 mode=`google` 必填 | Google OAuth Client Secret（严禁泄露） |
| `GOOGLE_OAUTH_AUTH_URL` | URL | `https://accounts.google.com/o/oauth2/v2/auth` | 否 | Google OIDC 授权地址 |
| `GOOGLE_OAUTH_TOKEN_URL` | URL | `https://oauth2.googleapis.com/token` | 否 | Google OAuth Token 交换端点 |
| `GOOGLE_OAUTH_USERINFO_URL` | URL | `https://openidconnect.googleapis.com/v1/userinfo` | 否 | Google OIDC UserInfo 端点 |
| `GOOGLE_OAUTH_JWKS_URL` | URL | `https://www.googleapis.com/oauth2/v3/certs` | 否 | Google OIDC ID Token JWKS 验签地址 |

---

## 三、邮件服务、媒体对象存储与全文搜索

| 变量名 | 类型 | 默认值 | 生产必填 | 用途与安全要求 |
| :--- | :--- | :--- | :---: | :--- |
| `MAIL_TRANSPORT` | `fake \| http \| smtp` | `fake` | **生产必设 `smtp` 或 `http`** | 出站邮件通道；注意绝不可保留 `fake` 对外服务 |
| `MAIL_FROM` | RFC 发件人 | `HelloPit <noreply@hellopit.local>` | **是** | 平台发信地址，与用户收件域名白名单完全隔离 |
| `MAIL_EHLO_DOMAIN` | 域名 | 无 | 推荐（SMTP 模式） | `SmtpMailAdapter` 握手 EHLO 与 `Message-ID` 域名 |
| `MAIL_HTTP_ENDPOINT` / `MAIL_HTTP_API_KEY` | URL / **Secret** | 无 | 当 transport=`http` 必填 | HTTP 邮件服务商端点与 API 密钥 |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_SECURE` | SMTP 连接参数 | port=`587` | 当 transport=`smtp` 必填 | SMTP 服务器凭证；`SMTP_PASS` 严禁写入仓库 |
| `MEDIA_STORAGE_MODE` | `fake \| s3` | `fake` | **生产必设 `s3`** | 公开图片存储后端 |
| `MEDIA_PUBLIC_BASE_URL` | URL | `https://cdn.hellopit.invalid` | **是** | 必须为与主站隔离的独立 Origin 域名（防同域 XSS） |
| `MEDIA_MAX_UPLOAD_BYTES` / `MEDIA_MAX_DIMENSION` / `MEDIA_ORPHAN_TTL_HOURS` | 正整数 | `5242880` / `4096` / `24` | 否 | 单图 5MB、4096px 及孤儿文件 24h 清理策略 |
| `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` / `S3_FORCE_PATH_STYLE` | S3 参数 | `region=auto` | 当 storage=`s3` 必填 | S3 兼容存储连接与密钥 |
| `SEARCH_PG_TS_CONFIG` | PostgreSQL 分词器名 | `simple` | 否 | 仅接受 `/^[a-z0-9_]+$/i`；安装 `zhparser` 等扩展后可切换 |

---

## 四、高敏加密、商家/交易策略与在线更新配置

| 变量名 | 类型 | 默认值 | 生产必填 | 用途与安全要求 |
| :--- | :--- | :--- | :---: | :--- |
| `MERCHANT_IDENTITY_HMAC_KEY_VERSION` | `1..10` | `1` | 否 | 当前用于自然人去重 HMAC 写入的密钥版本 |
| `MERCHANT_IDENTITY_HMAC_KEY_V1` | >=16 位 (**Secret**) | 开发占位默认值 | **生产强阻断必填** | 必须替换为 32+ 字节 KMS 密钥；若未替换 `/api/health` 报 `secretsHardened=false` |
| `MERCHANT_IDENTITY_HMAC_KEY_V2` | >=16 位 (**Secret**) | 无 | 密钥轮换时填写 | 新旧并行只读查重轮换密钥 |
| `MERCHANT_EVIDENCE_ENCRYPTION_KEY` | >=16 位 (**Secret**) | 开发占位默认值 | **生产强阻断必填** | 商家认证敏件 AES-256-GCM 独立加密密钥 |
| `MERCHANT_EVIDENCE_S3_BUCKET` | 字符串 | 无 | 生产启用 S3 敏件必设 | 与公开图片桶物理隔离的私有 S3 桶 |
| `MERCHANT_VERIFICATION_VALIDITY_DAYS` / `EXPIRING_REMINDER_DAYS` / `EVIDENCE_RETENTION_DAYS` | 正整数 | `365` / `14` / `90` | 按合规核定 | 商家认证有效期、到期前提醒与原件过期清理天数 |
| `TRADE_INTENT_*` / `TRADE_*` | 正整数 | `72h`/`60m`/`30`/`72h`/`30d`/`10`/`14d`/`30d` | 按运营核定 | 交易意向过期与冷却、完成超时、无活动过期、Progress 限频与双盲评价窗口 |
| `HELLOPIT_APP_VERSION` | SemVer | `package.json` 版本 | 仅容器版本覆写使用 | 供 Updater/容器镜像显式标识当前运行版本号 |
| `UPDATE_MANIFEST_URL` | URL | 无 | 启用自动检测时选填 | 官方更新清单 URL（仅允许 `https://` 或环回测试 HTTP） |
| `UPDATE_TRUSTED_KEY_ID` / `UPDATE_TRUSTED_PUBLIC_KEY_PEM` | 公钥标识/PEM | `official-ed25519-v1` | 私有测试验签时选填 | 仅支持公钥（**严禁注入私钥**） |
| `UPDATE_MIN_DISK_FREE_MB` / `UPDATE_BACKUP_DIR` / `UPDATE_ARTIFACTS_DIR` | 数值 / 路径 | `512` / `/tmp/...` | 推荐生产设为持久目录 | 升级最小磁盘预留与升级前 `pg_dump` 存放路径 |
