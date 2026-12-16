# HelloPit V2 正式部署配置清单与初始化规范（DEPLOYMENT-CONFIGURATION）

> **文档目的**：集中收口 HelloPit V2 所有尚未锁定具体业务数值的配置项，明确每一项的数据类型、配置来源、安全边界、审计要求与上线门禁等级，同时定义生产空白名单下的**首次部署受控初始化流程**。  
> **红线声明**：严禁开发人员在源码、前端表单默认值或数据库迁移 SQL 中自行编造、硬编码任何尚未经产品与法务正式审批的数值、国家/地区清单或允许邮箱域名列表。

---

## 1. 配置治理原则

1. **配置门禁分层**：
   - **上线强阻断门禁（Release Blocker）**：未完成审批配置前，生产环境健康检查/启动门禁（或关键商业通道）禁止开放公网业务流量（例如中央邮箱域名白名单、首发地区开关、8 份法定正文、`zh-CN` 基础词条、身份 HMAC 密钥）。
   - **运行期可调参数（Configurable Runtime Policy）**：在发布前由产品负责人通过 `system_configs` 或管理后台填入初始合规值，支持后续不改代码平滑调整。
2. **空白名单原则不可妥协**：`email_domain_allowlist` 为空时永远执行 **`EMPTY_ALLOWLIST → DENY`**；绝不允许为了图首次登录方便而在代码或生产环境变量设置“允许任意域名的旁路开关”。
3. **集中只读校验 + 不可篡改审计**：所有高敏感配置（邮箱白名单、地区准入、HMAC 密钥版本、留存策略、防刷阈值）变更均必须记录操作人、时间、变更前后快照与审批/修改理由。

---

## 2. HelloPit V2 完整部署配置清单

| # | 配置名称 / 键名 | 覆盖范围与用途 | 数据类型 | 默认值是否允许为空 | 配置来源 | 安全边界 | 变更审计要求 | 上线前是否必须配置 |
| :-: | :--- | :--- | :--- | :---: | :--- | :--- | :--- | :---: |
| 1 | `jurisdiction_policies`（全表 / 首发地区清单） | **首发开放国家和地区**（ISO 3166-1 alpha-2，控制个人/企业商家认证开放、受限交易类型及适用法域） | `Record<ISO2, JurisdictionPolicy>`（含 `country_code`, `individual_merchant_enabled`, `business_merchant_enabled`, `restricted_trade_kinds`, `applicable_legal_jurisdiction`, `requires_manual_review`） | **是**（空表等效全地区禁止商家认证：`403 JURISDICTION_RESTRICTED`） | `legal.jurisdiction_policies` 表（Admin 管理台） | 未显式启用地区默认禁止一切商家认证；禁止仅凭 IP 地理定位覆写地区判定 | 必须写入 `moderation_logs` 与政策变更审计（含修改人、理由、前后值） | **是**（开放任何地区商家能力前强阻断） |
| 2 | `jurisdiction_policies.min_age_years` / `legal.default_min_age_years` | **年龄门槛**（按司法辖区或站点最低注册/交易年龄要求） | `integer`（正整数，如按地区配置覆盖或全局保底） | **否**（进入公网注册/认证前必须有正式法务审定值） | `legal.jurisdiction_policies` + `system_configs` | 注册、个人认证及隐私请求核验按声明主体规则校验；禁止前端绕过 | 须经法务确认并写 `moderation_logs` 审计 | **是**（正式开放公网注册前） |
| 3 | `email_domain_allowlist`（全表） | **初始邮箱域名白名单**（全站 15 类邮箱触点唯一事实源，含 `normalized_domain`、`is_enabled`、`allow_subdomains`） | `Array<{ normalized_domain: string, is_enabled: boolean, allow_subdomains: boolean }>` | **是（启动安全默认值）**——空表严格执行 `EMPTY_ALLOWLIST → DENY` | `identity.email_domain_allowlist` 表（**安装后由首位 Admin 登录 `/admin` 后台添加**；`bootstrap-allowlist` 仅保留为紧急运维恢复工具） | Default Deny；IDNA + 去单点 + 小写精确匹配；禁止在代码中预置；严禁对普通接口或客户端暴露完整名单；不限制平台 `MAIL_FROM` 发件域 | 全量变更同步写 `email_domain_allowlist_audits`（禁止 UPDATE/DELETE）与 `moderation_logs` | **是（开放公网普通注册/登录/发信前强阻断；安装时不要求预填）** |
| 4 | `MERCHANT_KYC_PROVIDER_CONFIG` / `kyc_providers` | **身份认证服务商**（自然人身份核验与企业主体核验供应商、API 端点、密钥与稳定主体令牌能力标志） | `JSON Object` + 环境变量密钥（`provider_name`, `mode: fake\|vendor`, `supports_stable_subject_token`, `endpoint`, 密钥等） | 测试环境允许 `fake`；生产未配置时允许草稿但**阻断正式提交外部自动核验** | 环境变量密钥 + `system_configs` | 密钥禁止入库或进日志；禁止使用假验证器进入生产；回传原始材料必须直接进独立私有加密分区 | 变更供应商或切换模式记录审计日志与变更审批单号 | **是**（开放商家认证前强阻断；V2-T01~T08 阶段可置停用/Mock） |
| 5 | `legal.retention_rules` & `MERCHANT_EVIDENCE_RETENTION_DAYS` | **敏感材料与各类数据留存期限**（认证敏件原件清理天数、导出下载链接 TTL、已终结交易联系方式隐藏/清理天数、法定保留底线） | `Record<DataCategory, { min_days: number, max_days: number, legal_basis: string }>` | **否**（启用商家审核或隐私删除处理前必须配置明确天数） | `legal.retention_rules` 表 + `system_configs` | 认证证件原件不得默认永久保存；定时清理 Worker 到期执行不可逆销毁并留脱敏审计；法定保留规则优先于普通删除 | 由执业法务审定后写入并记录不可篡改配置审计 | **是**（启用商家人工审核与删除流前强阻断） |
| 6 | `marketplace.intent_ttl_hours` & `intent_cooldown_policy` | **Trade Intent 有效期**与拒单/撤回/过期后重发冷却期、单日意向限额 | `{ intentTtlHours: integer, declineCooldownMinutes: integer, withdrawCooldownMinutes: integer, dailyIntentLimitPerParty: integer }` | **否**（启用 `V2-T12` 正式交易意向流前必须配置） | `system_configs` | 必须全部 > 0；高并发由数据库约束与 Redis 限流协同保护，禁止前端传参覆盖 TTL | Admin 变更写 `moderation_logs`（前后数值与理由） | **是**（开放交易市场模块前强阻断） |
| 7 | `marketplace.completion_claim_ttl_hours` & `completion_reclaim_cooldown_minutes` | **交易完成确认期限**（`CompletionPending` 超时自动退回 `InProgress` 时限及重复声明冷却） | `{ claimTtlHours: integer, reclaimCooldownMinutes: integer }` | **否**（启用 `V2-T13` 完成确认前必须配置） | `system_configs` | 严禁设 0 或自动跳转 `Completed`；超时仅退回 `InProgress` 且不刷新 `last_meaningful_activity_at` | Admin 变更写 `moderation_logs` | **是**（开放交易市场模块前强阻断） |
| 8 | `marketplace.tx_inactivity_expire_days` & `tx_expire_reminder_days` | **交易长期无活动期限**（`InProgress` 基于 `last_meaningful_activity_at` 自动转为 `Expired` 天数及过期前提醒天数） | `{ inactivityExpireDays: integer, reminderBeforeDays: integer }` | **否**（启用 `V2-T14` 自动过期 Worker 前必须配置） | `system_configs` | `reminderBeforeDays < inactivityExpireDays`；仅可配置的有效操作刷新活动时间，系统提醒与登录不刷新 | Admin 变更写 `moderation_logs` | **是**（开放交易市场模块前强阻断） |
| 9 | `marketplace.progress_update_policy` | **交易进度限频与长度约束**（最小间隔/窗口上限与单条最大字符数） | `{ maxLengthChars: integer, minIntervalSeconds: integer, maxCountPerTransaction: integer }` | **否**（启用 `V2-T14` `Progress Update` 前必须配置） | `system_configs` | 必须有明确上限与最小间隔，严防通过高频无意义刷进度无限延迟 `Expired`；严禁承载支付密码等高敏正文 | Admin 变更写 `moderation_logs` | **是**（开放交易市场模块前强阻断） |
| 10 | `merchant.posting_rate_policy` & `merchant.max_businesses_per_member` | **商家发帖频控**（新认证商家初期考察限额、常态商家/操作人发帖频控及单 Member 最多关联企业上限） | `{ newMerchantProbationDays: integer, newMerchantDailyTopicLimit: integer, steadyDailyTopicLimit: integer, maxBusinessesPerMember: integer }` | **否**（启用 `V2-T11` 双轨商家发帖前必须配置） | `system_configs` | 新认证 `TL0–TL2` 商家严控初期上限防止刚过审即批量垃圾发帖；频控同时校验 `merchant_id` 与 `actor_account_id` | Admin 变更写 `moderation_logs` | **是**（开放商家发帖通道前强阻断） |
| 11 | `jurisdiction_policies.privacy_request_sla_days` | **隐私请求处理期限**（按适用国家/地区配置的法定响应 SLA 天数，禁止写死单一全球数字） | `integer`（正整数天数，支持不同法域独立值及超期前内部告警天数） | **否**（启用 `V2-T06` 隐私中心前必须配置） | `legal.jurisdiction_policies` + `system_configs` | 超期前触发后台内部告警提醒；任何配置修改不得缩短或跳过身份核验步骤 | 法务审定配置，变更记录 `moderation_logs` | **是**（开放隐私请求受理前强阻断） |
| 12 | `marketplace.review_window_policy` & `review_anti_farm_policy` | **评价提交窗口、双盲自动公开时限与短期重复交易防刷权重** | `{ reviewWindowDays: integer, blindRevealHours: integer, repeatPairCooldownDays: integer, repeatPairWeightFactor: number }` | **否**（启用 `V2-T16` 双盲评价前必须配置） | `system_configs` | `0 <= repeatPairWeightFactor <= 1`；必须仅限 `Completed` 交易，双盲超时由 Worker 幂等公开 | Admin 变更写 `moderation_logs` | **是**（开放交易评价前强阻断） |
| 13 | `IDENTITY_HMAC_MASTER_KEYS` & `IDENTITY_HMAC_ACTIVE_VERSION` | **自然人去重 Keyed HMAC 密钥环与生效版本**（含多版本只读轮换密钥） | `JSON Map<smallint, 256bit+ Secret>` + `smallint` | **否**（开启个人商家核验前必须由 KMS/安全环境变量注入） | KMS / 独立隔离环境变量（**绝不入库**） | 与普通应用配置隔离，禁止进任何日志、报错、镜像打包层；旧版本密钥仅保留查重只读权 | 密钥版本切换记录变更单与时间点（不记录密钥值） | **是**（启用个人商家认证前强阻断） |
| 14 | `MAIL_EHLO_DOMAIN` / `MAIL_MESSAGE_ID_DOMAIN` / `MAIL_UNSUBSCRIBE_TOKEN_TTL_DAYS` | **SMTP 发信域身份与退订凭据有效期** | `string` (合法域名) + `integer` (正整数天) | `MAIL_FROM`/`MAIL_EHLO_DOMAIN` 生产非空；Token TTL 必非空 | 环境变量 + `system_configs` | 平台自身 `MAIL_FROM` 与 `MAIL_EHLO_DOMAIN` 与用户收件白名单完全隔离；退订 Token 库内仅存 SHA-256 哈希 | 基础设施变更审批记录 | **是**（启用外发邮件服务前） |
| 15 | `LEGAL_PUBLISHED_DOCUMENTS_INITIALIZED`（8 份文档首版发布） | **8 份法定文档 `zh-CN` 完整首版与可选 `en` 版**（需经执业法务审定正式正文） | `legal_documents` + `legal_document_versions`（不可变首版记录） | **是**（未发布则拦截受保护同意节点） | `legal` 管理员发布接口 | 发布即不可变并计算 `content_sha256`；禁止空文本发布或未经审定占位文本上线 | 写入不可变版本表与 `moderation_logs` | **是（强阻断）**——正式对外服务前 |
| 16 | `MIGRATION_LOCK_TIMEOUT_MS` | **数据库迁移阶段 A 事务锁等待超时** | `integer`（毫秒正整数） | 是（部署脚本建议显式指定安全毫秒值） | 环境变量 / `migrate.ts` | 超时即快速失败并原子回滚，绝不无限堵塞线上用户业务读写 | 记录于部署变更流水 | 推荐部署时配置 |

---

## 3. 安装后受控初始化与防自我锁死 Runbook（RC 更新）

为严格保证 **`EMPTY_ALLOWLIST → DENY` 永不妥协**，同时免除安装前手写域名的繁琐并杜绝管理员锁死，系统采用「安装后本地引导首位管理员 -> 登录后台配置白名单」流程：

### 3.1 首次安全初始化流程
1. **阻断公网常规入口（或仅放行管理员访问）**：完成基础镜像启动与 `node dist/migrate.cjs` 两阶段迁移（此时 `email_domain_allowlist` 为空，系统安全拒收一切普通邮箱注册、登录与外发请求）。
2. **签发一次性引导凭证**：在运维主机/容器内运行 `node dist/init-setup-token.cjs --actor "<ops-operator>"` 获取短时效一次性 Setup Token（数据库仅存 SHA-256 哈希）。
3. **创建首位本地 Super Admin**：访问 `https://<domain>/setup` 消费一次性凭证，创建拥有管理员用户名（无外域依赖）的 Super Admin；一次性凭证随即作废。
4. **登录后台完成高敏重验证并配置白名单**：
   - 在 `/login` 使用管理员用户名 + 密码登录并进入 `/admin`；
   - 通过「高敏密码重验证」后，在 `#admin-email-allowlist` 界面（支持单条/批量添加、检索过滤）写入首批经审批的允许邮箱域名；写入即时生效并同步记入 `email_domain_allowlist_audits` 与 `moderation_logs`。
5. **就绪探测与开放流量**：调用内部 `/api/health`，确认 `allowlistConfigured: true`、`secretsHardened: true` 后再开放外部普通用户流量。

### 3.2 日常防误操作锁死守卫与紧急自救工具
- **防删空守卫**：通过 Admin UI/API（`DELETE /api/v1/admin/email-allowlist/[domain]`）删除域名时，若会使全站活跃允许域名数量降为 `0`，或导致系统中所有依赖外域邮箱的非引导 `Admin` 账户均失去允许域，服务端强制拒绝并返回 **`409 ALLOWLIST_CANNOT_BE_EMPTIED`**。
- **紧急恢复 CLI（非常规安装路径）**：若极端事故导致全部域名失活且无本地引导 Admin 可用，**严禁开启代码级后门**，仅可由具备服务器 SSH 权限的运维负责人运行紧急恢复命令 `node dist/bootstrap-allowlist.cjs --domains "..." --actor "..." --reason "<incident-id>"` 恢复并留存独立恢复审计。

---

## 4. 上线前配置就绪总门禁（Configuration Gate Checklist）

在允许生产流量接入前，运维与发布负责人须逐项勾选确认：
- [ ] 管理员已在 `/setup` 完成首位 `Super Admin` 创建并登录 `/admin` 完成首个允许邮箱域名添加（`allowlistConfigured: true`）；
- [ ] `zh-CN` 全量 UI 词条及 64 个独立邮件模板 CI 校验 100% 通过；
- [ ] HelloPit 独立 R2 生产三桶（`hellopit-media`、`hellopit-private-evidence`、独立账号 `hellopit-backups`）及各自最小权限访问凭证已就绪；
- [ ] `TURNSTILE_MODE=cloudflare`、`GITHUB_OAUTH_MODE=github`、`GOOGLE_OAUTH_MODE=google` 已切换为真实生产密钥与回调 URL；
- [ ] 8 份正式法律文档已由执业法务审定并按 `v1` 不可变发布进 `legal_document_versions`；
- [ ] `jurisdiction_policies` 已录入首批开放国家/地区、年龄门槛与各地区 `privacy_request_sla_days`；
- [ ] 业务参数组（第 2 节第 4–12 项）均已在 `system_configs` 与 `retention_rules` 填入经产品/法务书面确认的非空合规值；
- [ ] `IDENTITY_HMAC_MASTER_KEYS`、`MAIL_FROM`、`MAIL_EHLO_DOMAIN` 与私有加密 S3 敏件桶权限隔离已配置并就绪。
