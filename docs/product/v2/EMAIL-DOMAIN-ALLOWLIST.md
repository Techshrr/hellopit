# HelloPit V2 全站中央邮箱域名白名单规范（EMAIL-DOMAIN-ALLOWLIST）

> **安全定位**：全站强制性基础设施与准入政策，**而非单纯的注册表单过滤器**。  
> **默认策略**：**Default Deny（默认拒绝）**。任何未在中央白名单登记的邮箱域名（包括白名单为空时），禁止执行一切邮箱相关业务操作（仅保留单向退订例外）。

---

## 1. 覆盖范围（全部 15 类触点无旁路）

中央白名单校验服务由 `identity` 模块统一暴露（`assertEmailDomainAllowed` / `isEmailDomainAllowed`），全系统所有模块、接口与 Worker 必须复用同一服务，严禁任何模块绕过或在本地另行维护正则/列表：

1. 邮箱注册（`POST /api/v1/auth/register`）；
2. 邮箱密码登录（`POST /api/v1/auth/login`）；
3. 邮箱验证激活（`POST /api/v1/auth/verify-email`）；
4. 验证邮件重发（`POST /api/v1/auth/verify-email/resend`）；
5. 密码重置申请与确认（`POST /api/v1/auth/password-reset/request`、`confirm`）；
6. 更换绑定邮箱发起（`POST /api/v1/auth/email-change/request`）；
7. 新邮箱绑定确认（`POST /api/v1/auth/email-change/confirm`）；
8. 旧邮箱验证 / 换绑安全提醒触发链路；
9. GitHub OAuth 首次建号或绑定涉及到邮箱地址的写入与验证；
10. 企业商家成员邀请（`POST /api/v1/merchants/[publicId]/members`）；
11. 企业商家 `Owner` 转移邀请（`POST /api/v1/merchants/[publicId]/ownership-transfer`）；
12. 商家认证申请与相关商家状态邮件通知；
13. `Trade Intent` 与 `Trade Transaction` 相关通知邮件；
14. 其他所有站内事件（法律变更、隐私请求、举报处置、社区活动等）触发的外部邮件发送；
15. 未来任何新增的邮箱读取、写入、绑定或投递流程。

---

## 2. 域名标准化与精确匹配规则

1. **提取与格式校验**：先按标准 RFC 语义解析唯一 `@` 之后的域名部分（拒绝多个 `@`、空本地名、含换行/控制字符/空白、IP 字面量 `[...]`、或连续点/首点导致的空标签等无效域名结构）。
2. **标准化管线（固定顺序，与 `ADR-0014` 一致）**：
   - 清理单个合法尾随根点（如 `gmail.com.` → `gmail.com`，禁止吞并多点）；
   - 使用标准 **IDNA (UTS #46 / Node `url.domainToASCII`)** 转换为规范化 ASCII Punycode（转换失败直接 DENY）；
   - 全字符转换为 **ASCII 小写**。
3. **严格精确匹配**：
   - 仅匹配数据库中有效白名单记录的 `normalized_domain`（且须为 `is_enabled = true`）。
   - **默认不允许子域名**：白名单中有 `gmail.com` **不代表**自动允许 `sub.gmail.com`（除非管理员显式添加且明确标记 `allow_subdomains = true` 的独立规则，禁止默认通配符 `*`）。
   - **绝对禁止子串匹配 / 后缀包含匹配**：拦截诸如下列伪造绕过攻击：
     - `user@notgmail.com`（防后缀包含）
     - `user@gmail.com.attacker.example`（防前缀包含）
     - `user@xn--...` 混合同形字仿冒域名（IDNA 标准化后精确拒绝）。

### 2.1 平台自身发件域名隔离与入站邮件范围声明
- **发件身份与收件白名单严格隔离**：系统发件配置 `MAIL_FROM`（及 SMTP/HTTP 发信服务商配置）代表**平台自身出站发信身份**，绝不经过用户收件邮箱域名白名单过滤（避免因未将平台发件域加入用户允许名单而阻断发信，或为了发信被迫向用户注册开放平台内部发件域名）。
- **明确无入站邮件（Inbound Email）业务**：HelloPit V2 不承担自建 MX 收信、邮件回复解析入站评论或自定义收件转发，所有邮件业务均为单向出站通知及 Web 退订确认闭环；如未来演进引入入站邮件，必须另行立项并执行 SPF/DKIM/DMARC 独立校验。

---

## 3. Default Deny 决策表与错误契约

| 输入域名评估状态 | 决策结果 | 响应 / 行为 |
| :--- | :---: | :--- |
| `ALLOWLISTED_DOMAIN` | **ALLOW** | 允许继续后续业务逻辑或发送邮件 |
| `NON_ALLOWLISTED_DOMAIN` | **DENY** | 写操作拒绝并返回统一错误 `403 EMAIL_DOMAIN_NOT_ALLOWED` |
| `UNKNOWN_DOMAIN` / 格式异常 | **DENY** | 拒绝，记入安全审计（若已格式无效可返 `400` 或统一不泄密拒绝） |
| `EMPTY_ALLOWLIST`（白名单表为空） | **DENY** | **生产与默认环境一律拒绝**，阻止一切邮箱注册、登录与发信 |

**保密与防枚举响应契约**：
- 统一返回 HTTP **`403` `EMAIL_DOMAIN_NOT_ALLOWED`**，提示文本如“当前邮箱域名暂未开放使用，请更换受支持的邮箱域名”。
- **密码重置防枚举前置校验**：`POST /api/v1/auth/password-reset/request` 必须在查库前先执行中央白名单校验——**非白名单域名直接返回 `403 EMAIL_DOMAIN_NOT_ALLOWED`（不查询 `accounts`，不泄露该邮箱是否注册过）**；仅处于白名单内的域名继续进入查库与发送流程并维持统一中性成功响应。
- **严禁**在错误响应或公开页面中泄露内部完整允许域名清单、命中规则细节或其他用户邮箱信息。

---

## 4. 集中管理、审计、缓存与环境启动门禁

1. **Admin 管理与不可篡改审计（唯一事实源强化纪律）**：
   - 仅有权 `Admin` 且在通过**高敏密码重验证**（`REAUTH_REQUIRED`）后，方可通过 `/api/v1/admin/email-allowlist` 或 `/admin#admin-email-allowlist` 查看、检索过滤、单条/批量新增（单批上限 100 条）或移出域名；每次修改强制填写理由并在事务中写入 `email_domain_allowlist_audits` 与 `Moderation Log`（记录操作人、添加与更新时间、变更前后值、原因）。
   - **禁止旁路与自我锁死守卫**：管理员（`Admin`）**严禁**借普通用户接口（如注册、换绑、OAuth 绑定或普通邀请接口）绕过中央白名单；删除域名时若导致 `email_domain_allowlist` 活跃记录归零（或使依赖外域邮箱的非引导活跃 Admin 全体失去可用域），管理端 API **强制拦截并返回 `409 ALLOWLIST_CANNOT_BE_EMPTIED`**，防止后台误删空导致管理员全体被锁死。
   - 具体生产允许域名清单由安装后的首位管理员登录后台配置，**禁止开发人员在源码或迁移脚本中擅自预置未批准域名**。
2. **缓存与即时失效**：
   - 校验服务可利用进程内短缓存 + Redis 共享版本号缓存提速；管理员或紧急恢复 CLI 任意增删操作必须**立即触发缓存失效/版本递增**，确保全实例（Web 与 Worker）秒级同步最新白名单。
3. **部署与测试环境规范**：
   - 生产环境部署就绪检查（`/api/health`）如实报告 `allowlistConfigured`（空白名单时对外提示 `empty_default_deny` 并拦截全部普通邮箱业务）。
   - 自动化测试环境必须通过测试配置或管理接口显式写入隔离测试域名，**严禁通过“在测试环境关闭白名单校验开关”来绕过测试**。

### 4.1 安装后管理员首次配置流程（替代安装前预先写入）
由于 `EMPTY_ALLOWLIST` 严格遵循 **DENY**，全新库迁移完成后 `email_domain_allowlist` 为空，系统安全关闭普通邮箱注册与收发，并进入受控初始化引导态（详见 `ADR-0014` RC 修订节与 [ADMIN-OPERATIONS-GUIDE.md](../../ops/ADMIN-OPERATIONS-GUIDE.md)）：
1. 安装部署后由运维人员执行一次 `node dist/init-setup-token.cjs` 签发短时效一次性初始化凭证（DB 仅存 SHA-256 哈希）；
2. 运维或超级管理员访问 `/setup` 创建首位 `Super Admin`（使用本地用户名与高强度密码，一次性凭证即刻消费失效）；
3. 首位管理员凭用户名登录 `/login` -> 进入 `/admin` 完成密码重验证 -> 在「6. 中央邮箱域名白名单管理」单条或批量添加经批准的允许域名（添加后秒级全局生效）；
4. 仅当极端灾难场景导致所有白名单及管理员全部失联时，才允许使用 `bootstrap-allowlist`（`node dist/bootstrap-allowlist.cjs`）作为**紧急运维恢复工具**写入恢复域名并记录强制审计日志。

---

## 5. 域名被移出白名单后的既有账户保护与 OAuth/隐私防绕过策略

> **单一事实源原则**：`email_domain_allowlist` 为全站唯一事实源，不在 `accounts` 表持久化冗余域名状态列，消除大表回填漂移与同步遗漏风险。

当原本允许的域名（例如 `oldmail.example`）因安全或合规原因被管理员从白名单移除：
1. **温和保护存量资产**：**不自动删除账户、不自动永久封禁账户、不删除历史 Topic/Trade Transaction 记录**；
2. **立即实时封堵邮箱能力**：
   - 全站业务入口与 Worker 在每次登录、验证、重发、改密、发帖、交易操作及发信前**实时查询中央白名单**（唯一事实源），立即判定原绑定邮箱处于不可用状态；
   - **立即阻止**使用该邮箱继续密码登录、验证、密码重置、绑定、邀请，并**严禁向其继续发送任何可选邮件（`community_activity`、`trade_updates`、`product_updates`）或正常业务邮件**（已进入 `outbox_events` 的待发任务同样在 Worker Check 1 被拦停为 `blocked_allowlist` 终态）；
3. **GitHub OAuth 三条路径防绕过细则**（对照 V1 `src/modules/identity/oauth-service.ts`）：
   - **首次 OAuth 建号**：若 GitHub 返回的 `profile.email` 缺失或不在中央白名单中，**直接拒绝建号并返 `403 EMAIL_DOMAIN_NOT_ALLOWED`**（严禁将非白名单邮箱写入 `accounts.email` 或绕过直接激活）；
   - **既有绑定 OAuth 登录自救会话边界**：若已有账号主邮箱因域名移出白名单而失效，允许仍持有有效会话或通过原绑定的 GitHub OAuth 登录进入**受限自救上下文**——该上下文**仅允许**在安全设置中换绑白名单新邮箱（**新邮箱必须重新完成验证激活**后方可恢复全部功能）、查看隐私请求与导出下载、退出登录或退订，**严禁借有效 OAuth 登录绕过白名单执行发帖、发起/接受交易、接收业务邮件或商家操作**；
   - **已登录绑定 OAuth 与 `provider_email` 隔离**：已登录激活账户仅在主邮箱仍位于白名单内才可绑定新 OAuth；`oauth_identities.provider_email` 严禁被任何发信流程用作发件目标邮箱。
4. **原邮箱失去白名单资格后的隐私请求处理规范（7 项强制原则，闭合事项 B）**：
   - **绝不向白名单外邮箱自动发信**：任何情况下绝不为了方便交付隐私结果而突破 `Default Deny` 向白名单外邮箱自动发信，亦不允许借 OAuth、邮件发送接口或 Worker 绕过中央白名单；
   - **独立受控隐私请求入口**：对已无法登录或原邮箱失白名单的用户提供独立公开受控隐私请求提交入口；
   - **充分身份核验**：受理与结果交付前必须完成充分的多维身份核验（账户持有证据核对 / 人工合规核验），防止越权套取他人导出包；
   - **安全认证会话受保护下载优先**：若用户仍持有有效认证会话（或有效既有 OAuth 受限自救会话），优先通过该安全会话在隐私中心受保护下载通道（短时一次性签名验证）交付数据导出与结果通知，不依赖外部邮件传送；
   - **人工合规交付兜底**：无法使用上述在线安全会话通道时，转入后台人工核验与合规离线/受控交付流程（全流程写不可篡改隐私请求审计，绝不把系统自动出站邮件通道当作例外绕过）；
   - **换绑白名单邮箱必须重验**：用户如希望恢复账号与邮件接收能力而换绑至允许域新邮箱，必须对新邮箱完整履行验证流程，严禁未验证直接绑定生效；
   - **失全凭据恢复严格受控**：失去全部在线会话与 OAuth 的账户恢复亦仅限通过此受控人工核验流程完成，绝不放宽白名单校验规则。

---

## 6. 唯一单向例外：已签发退订凭据

- 退订仅能单向减少可选邮件发送，保护用户不被打扰。
- 因此，即便收件人所属域名随后被从白名单移出，已持有的有效未过期退订 Token 仍允许经 `POST /api/v1/notifications/email/unsubscribe` 成功关闭可选邮件订阅。
- **严禁借退订例外**完成注册、绑定、验证、重新订阅（开启接收）或触发任何新邮件发送。

---

## 7. 业务入口 + Worker 发送前双重拦截机制

```
[业务入口 / API] ──(1) assertEmailDomainAllowed(email) ──▶ 若不在白名单：立即 403 EMAIL_DOMAIN_NOT_ALLOWED
        │
        ├─▶ 路径 A（含明文 Token 认证直发）：经白名单+抑制校验后内存渲染发送（禁落 outbox_events）
        │
        ▼ 路径 B（同一 DB 事务）
[outbox_events 入库]
        │
        ▼
[BullMQ Worker 投递前] ──(2) 实时再查中央白名单 + email_preferences + email_suppressions
        │
        ├─▶ 若命中白名单/退订/抑制拦截：落库 email_deliveries 终态，正常返回结束 Job（严禁抛异常重试/入死信）
        └─▶ 若允许且未退订：调用 MailAdapter.send() 发送 HTML + Text 双格式邮件
```
