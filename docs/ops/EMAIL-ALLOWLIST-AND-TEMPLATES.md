# HelloPit 邮箱域名白名单、集中模板体系与退订机制说明

> **对应源码**：`src/modules/identity/email-allowlist-service.ts`、`src/modules/notification/email-templates.ts`、`src/modules/notification/email-dispatch-service.ts`、`src/app/email/unsubscribe/page.tsx`

---

## 1. 全站中央邮箱域名白名单（Default Deny）

1. **安全基线（`EMPTY_ALLOWLIST -> DENY`）**：
   - 中央 `email_domain_allowlist` 表是全站唯一邮箱准入事实源（不在 `accounts` 表持久化冗余域名状态）。
   - 系统安装初始状态白名单为空，所有普通用户的邮箱注册、验证码发送、邮箱登录、密码重置、换绑邮箱、GitHub OAuth 绑定与异步邮件外发均默认拒绝并返回中性提示或 `403 EMAIL_DOMAIN_NOT_ALLOWED`，直至首位超级管理员登录后台完成首条允许域名配置。
2. **UTS #46 IDNA 标准化与防绕过校验**：
   - 抽取单个 `@` 后域名，拒绝空标签、空白字符、CRLF 换行及 IP 字面量。
   - 清理合法单个尾随根点后经 Node 内置 UTS #46 `domainToASCII` 规范化并转纯小写 ASCII；严格精确匹配（可选开启 `allowSubdomains`），绝不使用后缀字符串包含，杜绝 `notgmail.com` 等伪造绕过。
3. **管理员防自锁与应急自救**：
   - 超级管理员在 `/admin?section=settings` 支持关键词筛选、状态筛选、单条或批量（最多 100 条）增删域名，操作须经过密码重验证与审计留痕。
   - 禁止删除最后一个活跃域名或使依赖外域的非引导管理员失效（返回 `409 ALLOWLIST_CANNOT_BE_EMPTIED`）。
   - 极端全员失联场景可通过宿主机执行 `node dist/bootstrap-allowlist.cjs` 应急写入并留下独立紧急审计来源。
4. **域名移出与受限自救上下文**：
   - 某域名从白名单移出后，Worker 发送队列前的二次实时检查立即拦截该域名所有可选与普通邮件并落库 `email_deliveries`（`blocked_allowlist` 终态，不入死信队列重试）。
   - 既有账号保留历史讨论、交易与隐私数据，仍可通过受限会话或非白名单原邮箱隐私请求入口申请个人数据导出或换绑白名单新邮箱。

---

## 2. 集中式邮件模板目录与网站基础设置注入

- **63 项业务场景 / 62 套集中模板**：覆盖账户安全（#1–#10）、商家认证与企业管理（#11–#25）、交易意向/过程/完成/评价（#26–#44）、举报与治理（#45–#49）、法律与隐私请求（#50–#59）、社区动态（#60–#63）。
- **动态品牌资产实时接入**：`email-dispatch-service.ts` 在发信前读取持久化 `SiteBasicSettings` 与已上传的 `email_logo` 品牌图，确保所有系统邮件的标题品牌名、发信页眉图片（外链防注入转义）及页脚版权主体声明始终与后台系统设置一致。
- **双通道安全投递**：
  - **路径 A（内存直发）**：含一次性明文 Token 的高敏即时安全邮件（注册验证码、邮箱验证、密码重置、换绑、企业邀请、Owner 转移、隐私核验）仅在内存渲染并调用适配器直发，数据库仅存安全哈希，绝不写入 `outbox_events` 与日志。
  - **路径 B（Outbox + Worker）**：不含秘密明文的领域事件通知入库 Outbox 并由 Worker 经 BullMQ 幂等投递，发送前实时复核白名单、硬退信抑制表（`email_suppressions`）与收件人最新退订偏好。

---

## 3. 邮件偏好中心与 RFC 8058 一键退订

- **通知分类隔离**：
  - 可自由退订类别：`community_activity`（社区回复/提及/关注/点赞聚合）、`trade_updates`（普通交易进度备注）、`product_updates`（产品公告）。
  - 不可退订必要通知：`mandatory`（账户验证、安全告警、商家资质与所有权安全、交易状态终态与举报处置、重大法律政策更新、隐私请求结果）。
- **安全免登退订闭环**：
  - 每封可退订邮件均附带 `multipart/alternative` 纯文本 + HTML 正文、`List-Unsubscribe` 及 `List-Unsubscribe-Post: List-Unsubscribe=One-Click` 头；
  - 访问 `GET /email/unsubscribe?token=...` 严格只读展示退订类别与确认按钮（防止安全网关/邮件预览预抓取导致误退订），仅用户主动触发或邮箱客户端发出 `POST /api/v1/notifications/email/unsubscribe` 时才持久化退订生效；退订可选邮件绝不影响站内消息中心实时提醒。
