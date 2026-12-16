# ADR-0014：集中式多语种邮件模板、RFC 8058 退订体系与全站邮箱域名白名单

- Status: Accepted (V2 Baseline)
- Date: 2026-12-14
- Context: V1 仅具备基础 SMTP / HTTP 纯文本发信适配器与零散注册/改密邮件文本，缺少统一多语种 HTML+纯文本模板目录、邮件偏好与退订闭环，也未对外部邮箱域名施加集中准入限制。随着 V2 拓展至全球市场并引入商家认证、交易流转、重大法律变更与隐私导出等大量邮件场景，必须确立严密的邮件治理与准入防线。

## Decision

- **集中式多语种邮件模板系统（归属 `notification` 模块）**：
  - 所有对外业务邮件统一由 `notification` 模块集中管理模板与事件映射，严禁在各业务 Service 内硬编码邮件标题与正文；`zh-CN` 为默认及唯一回退语言，提供 `en` 可选语言，当目标语言缺失对应模板或局部词条时实行**整封模板级全量回退 `zh-CN`**（严禁半中半英混合）；按收件人账户语言偏好与 IANA 时区格式化；支持 HTML + 纯文本双格式（补齐 `SmtpMailAdapter` 原生 MIME `multipart/alternative`、`Date`/`Message-ID`/`EHLO`/CRLF 注入拦截及行长折叠支持）、响应式移动端布局、动态内容转义与统一页眉页脚。
  - **零敏感泄露与双路径/Token 六要素**：邮件正文严禁直接写入未授权或私密交易联系方式、`Progress Update` 原文、原始认证材料或原始安全 Token（操作链接仅带一次性短时限安全 Token 或受控登录页面入口）。包含**一次性明文安全 Token** 的即时认证邮件（注册验证、重发验证、密码重置、换绑确认、企业邀请、Owner 转移、隐私核验）走 **路径 A（`notification` 统一内存渲染直发网关）**，严格遵守 **数据库仅存哈希、明文仅存短暂内存、禁入 `outbox_events`、禁入日志/异常/Tracing/分析埋点且 URL 脱敏、发送失败作废旧哈希安全重签发、原子消费防重放与 TTL/幂等保护**；不含明文 Token 的异步领域邮件走 **路径 B（`outbox_events` + Worker Pre-Send Gate）**。
- **邮件通知偏好中心、硬退信/投诉抑制与 RFC 8058 退订体系**：
  - 提供登录后偏好设置页 `/settings/notifications/email`、无需登录的公开退订确认页 `/email/unsubscribe?token=<opaque-token>` 及处理端点 `POST /api/v1/notifications/email/unsubscribe`。
  - 退订 Token 绑定收件人与邮件类别，数据库仅存安全哈希不直接暴露邮箱或主键；`GET` 仅展示确认界面不得产生副作用（防范邮件安全扫描器预取误退订），仅 `POST` 执行生效，并完整支持 RFC 8058 `List-Unsubscribe` 与 `List-Unsubscribe-Post: List-Unsubscribe=One-Click`。
  - 严格区分可退订可选通知（`Community Activity`、`Trade Updates`、`Product Updates`）与不可关闭的必要服务/安全通知（账户验证、密码重置、邮箱变更安全提醒、商家认证结果、Owner/权限安全变更、关键交易状态通知、重大法律政策更新、隐私请求与必要举报结果）；退订立即阻断对应可选邮件，但绝不影响站内通知；建立 `email_suppressions` 对硬退信/投诉地址实施抑制。
- **全站强制中央邮箱域名白名单（Default Deny，单一事实源）**：
  - 在 `identity` 模块提供集中式校验服务，**默认拒绝**一切白名单外或未配置（空表）的邮箱域名（`EMPTY_ALLOWLIST → DENY`）；**中央白名单是唯一事实源**，不在 `accounts` 表持久化冗余的 `email_domain_status` 列，消除管理员增删域名时的大表异步回填双源漂移风险；明确**平台自身发件域名（`MAIL_FROM`）与用户收件域完全隔离**（不受用户白名单拦截），且**入站邮件处理（Inbound Email）不属于 V2 范围**。
  - 标准化步骤：提取并校验单一 `@` 结构（拒绝空白/CRLF/IP 字面量/空标签）→ 清理单个合法尾随根点（`.`）→ 使用 UTS #46 IDNA（`domainToASCII`）转换为规范化 ASCII Punycode → 全 ASCII 小写化 → 完整精确匹配（默认不连带允许子域名，严禁子串/通配包含匹配以防 `notgmail.com` 等伪造绕过）。
  - **覆盖全部 15 类邮箱触点并实施双重校验（含 GitHub OAuth 与密码重置防绕过）**：业务入口（注册、登录、验证、重发、改密、换绑、GitHub OAuth 首次建号/自救会话边界/已登录绑定、企业成员/Owner 邀请、交易及商家通知等）立即返回不泄露清单详情的 `403 EMAIL_DOMAIN_NOT_ALLOWED`（密码重置先校验白名单，非白名单统一拒之而不泄露账户是否存在）；Admin 不得借普通用户接口绕过白名单，且后台删空守卫返 `409 ALLOWLIST_CANNOT_BE_EMPTIED`；BullMQ Worker 实际发信前**二次实时复查**中央白名单、抑制表与最新邮件偏好，命中拦截时落库 `email_deliveries` 终态并**正常完成 Job（严禁抛异常重试或入 `dead_letter`）**。
  - **域移出既有账户保护、首次引导与唯一退订例外**：历史域名被移出后不删号、不封禁、不删交易，实时阻断该邮箱继续登录、验证、改密与发信并**禁止继续发送任何可选邮件**；持有有效会话或通过已绑定 OAuth 仅允许进入受限自救上下文（换绑白名单新邮箱并重新验证激活、安全会话受保护隐私导出下载、登出、退订），严禁借此触发发帖/交易/普通业务发信（失全凭据隐私请求走充分核验 + 在线安全会话或人工合规交付）；已签发的有效退订凭据仍允许单向退订可选邮件（不得借此触发发信、注册或绑定）。首次部署须经受控运维 CLI `bootstrap-allowlist` 安全写入首批允许域名并记录审计；生产环境白名单未配置时禁止自动放行邮箱业务，不在代码中预设允许域名。

## Considered Options

- **各业务模块自行拼接文本调用 MailAdapter + 仅在注册页做前端/静态校验**：极易遗漏 OAuth/换绑/邀请入口，被安全审计或域移出后无法及时熔断，且无法防止扫描器误点退订。

## Consequences

- `shared/adapters/mail.ts` 扩展 `MailMessage.headers` 与 `SmtpMailAdapter` 的 MIME `multipart/alternative`、`Date`/`Message-ID`/`EHLO`/CRLF 安全组装；`notification` 新增集中模板目录、偏好、退订哈希 Token、退订记录、退信抑制与投递审计表；`identity` 新增可审计中央白名单表与共享校验 Service，实时联动入口与 Worker 投递前检查；生产启动/就绪检查需纳入白名单配置状态检查。

## RC Amendment (`v2.0.0-rc.1`) — 安装后由首位管理员在后台配置白名单

- **保留安全底线不变**：全站 `EMPTY_ALLOWLIST → DENY` 规则、标准化 15 类邮箱触点、防枚举契约、Worker 发送前二次核查及 RFC 8058 单向退订例外均**完全保留**，无任何弱化。
- **变更首次安装引导流程**：系统安装时不要求提前通过环境变量或命令行预先写入普通用户允许邮箱域。全新安装后系统进入受控未初始化状态：运维人员仅在本地执行一次 `node dist/init-setup-token.cjs` 签发一次性加密哈希 Setup Token，由首位本地 `Super Admin` 访问 `/setup` 完成账号创建（凭证即刻失效，内部使用 `.invalid` 占位标识隔离），随后经管理员独立入口 `/admin/login` 凭用户名+密码登录后台 `/admin`、完成密码重验证，在「系统设置」邮箱域名白名单页面（支持检索、批量添加、审计查看）配置首批允许域名。
- **V2 第一阶段发信界面语种收敛与动态品牌接入**：保持底层 `zh-CN` 回退校验不变，V2 首发阶段对外系统邮件统一以纯正简体中文渲染，并动态读取后台「系统设置」中持久化的 `SiteBasicSettings` 与 `email_logo` 品牌图标。
- **管理员本地登录限定规则**：用户名本地登录通道**严格限定于 `role = 'admin'` 且活跃的管理员账号**，对普通 Member/Moderator 用户名尝试统一返回相同 `401`，严禁借此绕过中央邮箱域名白名单。
- **CLI 定位调整**：`bootstrap-allowlist` 从正常安装必经流程移除，仅保留为管理员全员失联或极端场景下的**紧急运维恢复工具**（写独立紧急审计来源）。
