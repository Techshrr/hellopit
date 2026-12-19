# HelloPit 管理后台全功能操作手册（Admin Operations Guide）

> **访问入口**：`/admin`（综合治理与配置后台）与 `/admin/updates`（系统在线更新中心）。
> **安全边界**：所有管理员操作均须通过服务端 `role === "admin"` 鉴权、CSRF 校验、严格禁止缓存（`private, no-store`）并强制写入不可篡改 `moderation_logs`；高敏操作（白名单增删、商家状态变更、失联 Owner 恢复、在线升级执行、预览通道启用）须额外完成密码重验证（`REAUTH_REQUIRED`）。

---

## 1. 首位 Super Admin 创建与安全恢复

1. **安装后首次初始化**：
   - 在服务器容器执行 `node dist/init-setup-token.cjs --actor "<ops>" --ttl-minutes 60` 生成一次性 Setup Token（DB 仅存 SHA-256 哈希）；
   - 打开 `/setup` 输入 Token、管理员用户名（3–20 位 ASCII）及密码（>= 10 位），提交后进入后台；一次性凭证立即作废，系统中已有 Admin 时 `/setup` 与签发命令均永久关闭返回 `409`。
2. **管理员独立入口登录（`/admin/login`）**：
   - 在专属管理员入口 `/admin/login` 输入管理员用户名或邮箱与密码登录（内部隔离占位标识，**不受空邮箱白名单锁死**）；普通 `/login` 登录界面面向会员邮箱密码、GitHub OAuth 与 Google OAuth，不提供管理员用户名提示；普通会员/版主禁止借用户名登录绕过邮箱白名单（统一返回 `401`）。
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
   - 系统发件域 `MAIL_FROM` 与收件白名单相互独立，全站 **64 套唯一集中模板（覆盖 65 项业务场景）** 自动附带 `multipart/alternative` 与 RFC 8058 一键退订头（必要安全邮件除外）。
2. **S3 对象存储与敏感分区隔离**：
   - **公开讨论图片**：配置 `MEDIA_STORAGE_MODE=s3`、`S3_BUCKET` 与独立隔离域名 `MEDIA_PUBLIC_BASE_URL`；上传时自动检查 Magic Bytes、Sharp 重编码剥离 EXIF/GPS 并禁止 SVG。
   - **商家认证私有敏件**：必须配置独立 `MERCHANT_EVIDENCE_S3_BUCKET` 与 `MERCHANT_EVIDENCE_ENCRYPTION_KEY`，Admin 调阅均写入 `merchant_evidence_access_logs` 并由 Worker 按 `MERCHANT_EVIDENCE_RETENTION_DAYS` 到期销毁原件。

---

## 4. 管理后台九分组核心治理与系统设置

| 后台分组路由 | 核心能力 | 强制要求与注意 |
| :--- | :--- | :--- |
| `overview`（运营概览） | 核心待办汇总、未初始化警示、安全重验证 | 高敏操作须先完成当前会话密码重验证 |
| `users`（会员管理） | 版主委任、信任等级手动调整/解除、邀请码与封禁 | 管理员手动覆盖信任等级期间，自动评估任务不得越权改写 |
| `community`（社区治理） | 分类与版块编排、`置顶帖子聚合管理`（全站/版块设顶与权重）及公开处罚公示（`/ruling`）联动 | 仅管理员可设全站置顶；普通版主仅限授权版块置顶 |
| `merchants`（商家管理） | 商家资质审阅、状态停复、失联所有者恢复 | 调阅私有敏件必记审计；停用/恢复须密码重验证 |
| `trade`（交易治理） | 交易异常举报处置与违规评价隐藏 | 仅限社区治理，绝不修改交易主状态或重开已完成交易 |
| `compliance`（法律与合规） | 地区准入开关、8 份法定文档不可变发布、隐私导出审批 | 勾选重大变更时强制写入重签门禁 |
| `settings`（系统设置） | **网站基础信息与 SEO 设置**、**5 类品牌图标**、防灌水词表与冷却参数、策略参数与邮箱白名单 | 更改即生效，无需重建镜像 |
| `audit`（安全审计） | 全站不可篡改治理日志追溯检索 | 仅追加只读，不可删改 |
| `/admin/updates`（在线升级） | 通道切换、Ed25519 验签检查、预检与隔离升级队列 | 见 [ONLINE-UPDATE-SYSTEM.md](./ONLINE-UPDATE-SYSTEM.md) |
