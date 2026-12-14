# HelloPit 管理后台全功能操作手册（Admin Operations Guide）

> **访问入口**：`/admin`（综合治理与配置后台）与 `/admin/updates`（系统在线更新中心）。
> **安全边界**：所有管理员操作均须通过服务端 `role === "admin"` 鉴权、CSRF 校验、严格禁止缓存（`private, no-store`）并强制写入不可篡改 `moderation_logs`；高敏操作（白名单增删、商家状态变更、失联 Owner 恢复、在线升级执行、预览通道启用）须额外完成密码重验证（`REAUTH_REQUIRED`）。

---

## 1. 首位 Super Admin 创建与安全恢复

1. **安装后首次初始化**：
   - 在服务器容器执行 `node dist/init-setup-token.cjs --actor "<ops>" --ttl-minutes 60` 生成一次性 Setup Token（DB 仅存 SHA-256 哈希）；
   - 打开 `/setup` 输入 Token、管理员用户名（3–20 位 ASCII）及密码（>= 10 位），提交后进入后台；一次性凭证立即作废，系统中已有 Admin 时 `/setup` 与签发命令均永久关闭返回 `409`。
2. **管理员用户名本地登录**：
   - 在 `/login` 输入用户名与密码即可登录（内部隔离占位标识，**不受空邮箱白名单锁死**）；普通 Member / Moderator 禁止用用户名绕过邮箱白名单（统一返回 `401`）。
3. **管理员全员失联应急恢复**：
   - 若所有外域管理员均因域移出失效且丢失本地引导管理员密码，仅允许拥有宿主机终端权限的运维人员使用紧急恢复 CLI `node dist/bootstrap-allowlist.cjs` 或直接通过数据库管理员重置流程处理。

---

## 2. 邮箱域名白名单管理（`#admin-email-allowlist`）

- **基本原则**：`EMPTY_ALLOWLIST -> DENY`，系统安装后默认空表拒收一切普通用户的注册、邮箱登录、密码重置与外发业务邮件，直至管理员登录后台添加首个允许域名。
- **操作指南**：
  1. 在 `/admin` 顶部完成「密码重验证」；
  2. 支持**单条添加**与**批量添加**（单批最多 100 条，支持换行/逗号分隔，自动按 UTS #46 IDNA 标准化、去单个尾随根点、转 ASCII 小写并自动去重）；
  3. 支持按**关键词检索**与**状态筛选**（全部 / 已启用 / 已移出），列表清晰展示启用状态、是否允许子域名、操作人与最近修改时间，并实时呈最近修改审计记录；
  4. **自我锁死保护**：尝试删除最后 1 条活跃域名或使依赖外域的非引导 Admin 全体失能时，系统强制拦截并返回 `409 ALLOWLIST_CANNOT_BE_EMPTIED`；
  5. **域移出即时生效**：移出后秒级失效 Redis 缓存，已有该域账号进入受限自救上下文，Worker 队列中待发邮件立即拦截落库 `blocked_allowlist`。

---

## 3. SMTP 邮件与 S3 对象存储配置核对

1. **SMTP 邮件（出站与退订合规）**：
   - 配置 `MAIL_TRANSPORT=smtp`（或 `http`）、`SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`MAIL_FROM` 与 `MAIL_EHLO_DOMAIN`；
   - 系统发件域 `MAIL_FROM` 与收件白名单相互独立，全站 63 项业务场景 / 62 唯一集中模板自动附带 `multipart/alternative` 与 RFC 8058 一键退订头（必要安全邮件除外）。
2. **S3 对象存储与敏感分区隔离**：
   - **公开讨论图片**：配置 `MEDIA_STORAGE_MODE=s3`、`S3_BUCKET` 与独立隔离域名 `MEDIA_PUBLIC_BASE_URL`；上传时自动检查 Magic Bytes、Sharp 重编码剥离 EXIF/GPS 并禁止 SVG。
   - **商家认证私有敏件**：必须配置独立 `MERCHANT_EVIDENCE_S3_BUCKET` 与 `MERCHANT_EVIDENCE_ENCRYPTION_KEY`，Admin 调阅均写入 `merchant_evidence_access_logs` 并由 Worker 按 `MERCHANT_EVIDENCE_RETENTION_DAYS` 到期销毁原件。

---

## 4. 其余核心后台治理与系统设置模块

| 后台区块 / 路由 | 核心能力 | 强制要求与注意 |
| :--- | :--- | :--- |
| `#admin-taxonomy` | Tab 与 Node 编排、排序与启停 | 开关 `isTradeEnabled` 决定节点是否可发 Trade Topic |
| `#admin-registration` | 开放注册 / 邀请码注册切换与邀请码管理 | 邀请码明文仅签发时展示一次，DB 存哈希 |
| `#admin-configs` | 运行时策略（编辑窗口、Append 限制等） | 每次变更必填原因并留痕 `moderation_logs` |
| `#admin-jurisdictions` | ISO 3166-1 地区准入开关 | 未配置地区默认拒绝商家申请，须核定最低年龄与隐私 SLA 天数 |
| `#admin-legal-documents` | 8 份法定文档不可变版本发布 | 支持常规更新与「重大条款变更强制用户重新同意」 |
| `#admin-merchant-applications` | 个人/企业商家认证审核、退回补充或拒绝 | 禁止批准后自动提升用户 Trust Level |
| `#admin-merchant-governance` | 商家状态强制 `Suspended` / 恢复与失联 Owner 恢复 | 须高敏密码重验证；冻结商家不影响历史交易存证 |
| `#admin-privacy-requests` | 标准化隐私导出审核与合规注销处理 | 严格剔除内部 `resolutionNote` 与第三方隐私 |
| `#admin-trade-governance` | 交易异常举报处置与违规评价隐藏 | 仅限社区治理，绝不修改交易主状态或重开 `Completed` |
| `/admin/updates` | 系统在线更新中心与维护模式监控 | 见 [ONLINE-UPDATE-SYSTEM.md](./ONLINE-UPDATE-SYSTEM.md) |
