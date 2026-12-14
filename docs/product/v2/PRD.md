# HelloPit V2 产品需求规格（PRD）

> **状态**：已定案产品规格基线（基于 Q1–Q17 决策及三项全局专项）  
> **架构基线**：HelloPit V1 Modular Monolith（`ADR-0001`–`ADR-0007` 继续有效）  
> **目标用户**：全球技术社区用户、个人商家与企业商家  
> **默认语言**：简体中文（`zh-CN`，默认及唯一缺失翻译回退语言），可选切换 English（`en`）

---

## 1. 产品定位与核心原则

HelloPit V2 在不推翻 V1 高信息密度社区秩序（线性楼层、限时锁定、追加 `Append`、`TL0–TL7` 信任梯度、`Credit` 非货币化）的前提下，面向全球市场增量建设四大核心主干，将平台升级为**「全球化技术社区 + 个人/企业商家生态 + 信息撮合与轻量交易过程管理 + 规范化法务与邮件治理底座」**。

### 绝对产品红线（V2 始终坚守）
1. **纯信息撮合与过程记录**：严禁站内支付、充值、代收、余额钱包、资金托管、退款、提现或结算。
2. **绝不提供平台担保或交易仲裁**：平台不核验付款、物流交付或实际履约，不提供资金赔付，不对现实合同责任作出裁定。
3. **`Credit` 与商业解耦**：V1 `Credit` 保持非货币声望属性，不可用于交易折扣、抵扣或兑换现金/奖品。
4. **默认简体中文 + 默认拒绝邮箱白名单**：所有面向用户的文本首选简体中文回退；所有外部邮箱触点受中央白名单 Default Deny 保护。

---

## 2. 产品范围界定

### 2.1 正式纳入 HelloPit V2 的能力
1. **全球化与地区准入基础（Q1, Q13, Q14）**
   - 集中式多语种体系（`zh-CN` 默认及缺失回退、`en` 可选切换、保持 V1 无前缀永久 URL）。
   - 全库 UTC 存储 + 用户 IANA 时区格式化；精确交易金额 + ISO 4217 货币代码（不自动换算汇率）；UGC 原文不自动翻译。
   - 基于 ISO 3166-1 alpha-2 的配置化地区能力开关（区分 4 个独立地区字段，未配置地区默认禁止商家认证）。
2. **个人商家与企业商家体系（Q2, Q8, Q12）**
   - `Individual Merchant`（单一核验自然人跨账号上限 1 个，1:1 绑定 Member，无团队）与 `Business Merchant`（`Owner` / `Trade Manager` / `Editor` 三层最小权限，支持一名 Member 关联多个企业商家）。
   - 认证申请工作流与商家经营态（`Verified` / `Expired` / `Withdrawn` / `Suspended`）分离建模。
   - 认证商家可代表 `Merchant` 身份在 `TL0–TL2` 豁免发布 `Trade Topic`（与 `TL3+ Member` 形成双轨准入），配套商家反滥用风控。
   - 独立公开商家主页与精确限定核验事实的徽章（不暴露私有证件、法定编号等敏件）。
3. **轻量交易过程管理与评价/举报闭环（Q3–Q7, Q9–Q11）**
   - 覆盖 `sell` / `service` / `buy`（排除 `deal`）；按类型自动映射 `Buyer` / `Seller`；强制分离 `Trade Party`、`Actor Member` 与 `Trade Role`。
   - `Trade Topic` 与 `Trade Transaction` 采用 `1:N` 关系，独立生命周期与防误操作二次确认。
   - 独立 **`Trade Intent`**（`Pending` → `Accepted`/`Declined`/`Withdrawn`/`Expired`/`ClosedByTopic`）与五态 **`Trade Transaction`**（`InProgress`/`CompletionPending`/`Completed`/`Cancelled`/`Expired`）。
   - 交易成立（`InProgress`）后的单笔受控联系方式授权披露与可选追加式自述 `Progress Update`。
   - 复用 V1 `Moderation` 的**交易异常举报**（仅社区治理，不增设交易 `Disputed` 态、不重开 `Completed`、不设私有证据附件库）。
   - 仅限 `Completed` 交易的**双盲双向 `Trade Review`** 与 `Merchant Reputation`（防短期重复刷单）。
4. **完整法律政策体系、隐私请求与邮件治理体系（Q1, Q15, Q16, 专项 9.1–9.11）**
   - 8 份不可变版本化法律文档、三大关键节点分级显式同意与 Major Revision 重签拦截（注：**本规格仅定义法务版本与合规流程架构，不构成已经过执业律师审定的正式法律正文，亦不宣称自动满足全球所有司法辖区要求**）。
   - 标准化隐私请求工作流与异步脱敏自助数据导出（附明确的法定/对手方历史保留例外，不建重型客服工单）。
   - 集中式多语种（`zh-CN` 默认/`en` 可选）HTML + 纯文本邮件模板目录（覆盖 63 项场景 / 62 个集中唯一模板 ID）、SMTP `multipart/alternative`、邮件偏好中心（`/settings/notifications/email`）、免登录退订页（`/email/unsubscribe`）与 RFC 8058 一键退订。
   - 全站统一且不可绕过的**中央邮箱域名白名单（Default Deny）**（仅覆盖用户账户及出站业务收件域，与平台自身 `MAIL_FROM` 发件域隔离；V2 不设入站邮件处理）。

### 2.2 明确移出 V2（留作后续独立评估，不删 V1 既有安全能力）
- Giveaway / Lottery 免费抽奖与兑奖系统；
- 友情链接与赞助目录（Link Directory / Partner / Sponsor）；
- 品牌化外链跳转中间页（注：**V1 Markdown 外链安全、危险协议拦截与安全 `rel` 属性必须继续严格保留**）；
- Member Block（完整用户屏蔽机制；V1 单帖 `Ignore` 保留）；
- 每日签到机制升级（本地日期连续签到等）；
- 独立站内聊天 / Messaging 模块（全站 DM、交易聊天会话、已读回执、聊天私有附件等）；
- 交易纠纷私有证据附件上传系统及线上交易仲裁；
- 交易金额统计作为增长单一 KPI、自动汇率换算及 UGC 机器翻译；
- ByteMoot 历史数据导入。

---

## 3. 角色与跨维权限原则

| 主体 / 角色 | 说明与边界 |
| :--- | :--- |
| **Visitor / Unverified Account** | 按 V1 规则浏览公开 Topic、公开商家主页与公开法律文档；Unverified 写接口返 `403 EMAIL_NOT_VERIFIED` |
| **Member（TL0–TL7）** | 可用个人身份作为 `Trade Intent` 发起方参与交易（不要求 `TL3+`）；`TL3+` 可按个人身份发 `Trade Topic` |
| **Individual Merchant** | 单个核验自然人绑定的商家主体；通过个人认证且处于 `Verified` 时可在任意 TL 代表本人商家发 `Trade Topic` |
| **Business Merchant — `Owner`** | 企业最高管理角色（**不等同**法律意义上的法定代表人/股东/实际受益人）；管认证、成员、所有权转移、发帖与全部交易 |
| **Business Merchant — `Trade Manager`** | 管理企业 `Trade Topic`、处理 `Trade Intent` 与 `Trade Transaction`（含联系方式交换、进度、完成确认、取消、交易举报/评价）；无权修改主体认证或转移 Owner |
| **Business Merchant — `Editor`** | 仅维护企业商家公开资料与展示内容；**永久禁止**查看交易记录/意向/联系方式或发布/修改 `Trade Topic` |
| **Trade Party / Actor Member / Trade Role** | `Trade Intent` / `Trade Transaction` 的实体维度，分别指实际交易主体、实际点击操作人及在该笔交易中的 `Buyer` / `Seller` 身份 |
| **Moderator / Admin** | 仅负责社区治理、商家审核与系统配置（含白名单与地区开关）；默认不代为达成交易意向，不裁定现实合同款项 |

**不可侵犯的隔离规则**：`Trust Level`、`Merchant Verification`、`Merchant Reputation` 与全局 `role` 四个维度彼此正交，禁止任何自动联动提权或混用单字段存储。

---

## 4. 核心端到端用户旅程

### 4.1 全局准入、邮箱白名单与语言偏好
1. 新用户注册、密码登录、重发验证、找回密码、换绑邮箱、绑定 OAuth、接受企业邀请前，服务端首先执行**中央邮箱域名白名单校验**；非白名单或空白名单一律拒绝（`403 EMAIL_DOMAIN_NOT_ALLOWED`），且不向普通用户暴露清单详情（密码重置先校验白名单，避免借存在性探测枚举账户）。
2. 首次访问站点默认渲染 `zh-CN`；用户可在登录前后手动切换 `zh-CN` / `en` 并持久化偏好与 IANA 时区。
3. 注册提交前必须显式同意 `ToS`、`AUP` 并确认阅读 `Privacy Policy`（及适用的 `Cookie Policy`）；重大法律政策更新拒绝重签时（`409 LEGAL_ACCEPTANCE_REQUIRED`）仅阻断新发帖/新交易/新认证等受控写操作，始终保留公开浏览、退出、邮件退订、隐私请求及账号注销通路。

### 4.2 个人 / 企业商家认证与双轨发帖
1. 已激活 Member 在通过 `Jurisdiction Feature Gate` 校验后（显式声明主体地区且所在地区允许入驻），勾选同意 `Merchant Terms` 并提交最小必要主体资料（`Draft → Submitted → UnderReview`）。
2. 若被退回补件（`NeedsInformation`），补充后重新入审；通过后变为 `Verified`（申请单与经营态分开留痕）。
3. 处于 `Verified` 状态的个人或企业（`Owner` / `Trade Manager`）即使关联个人账号为 `TL0`，也可选择以商家主体身份发布 `sell` / `service` / `buy` 类型的 `Trade Topic`（须先确认 `Trade Disclaimer`），并受新商家初期防刷限流监管。

### 4.3 从 `Trade Topic` 到 `Trade Intent` 与 `Trade Transaction` 闭环
1. 非发帖方（个人 `TL0+` 或有效 `Verified Merchant` 授权成员，不可自买自卖）在 `Active` `Trade Topic` 下发起 `Trade Intent`（`Pending`），同主体同 Topic 至多 1 条 `Pending`；
2. 发帖方若接受（如该 Topic 已有进行中交易须二次弹窗确认防重承诺），在同一数据库事务内将该意向置为 `Accepted` 并生成初始状态为 **`InProgress`** 的 `Trade Transaction`；
3. 在 `InProgress` 阶段，双方可按需单笔授权交换私密联系方式，追加自述 `Progress Update`，或任一方填写原因单方取消（`Cancelled`）；
4. 任一方声明完成进入 `CompletionPending`（此时禁止直接取消），对方显式确认后进入终态 **`Completed`**（严禁同人双签；撤回、退回或超时自动退回均回到 `InProgress` 绝不推定完成）；
5. 长期无有效参与方活动（`last_meaningful_activity_at` 超限）的 `InProgress` 记录由 Worker 转为终态 **`Expired`**。

### 4.4 异常举报、双盲评价、隐私导出与邮件退订
1. **异常举报**：交易任一状态下，参与方均可提交结构化异常举报，由 Moderator/Admin 执行社区/商家/公开帖治理（不改写交易状态）。
2. **双盲评价**：交易 `Completed` 后双方在窗口期内各自评价 1 次，双方提交同时公开或过窗口自动公开；对商家评价经反刷权重后记入 `Merchant Reputation`。
3. **隐私请求与邮件管理**：用户可在 `/settings/notifications/email` 管理可选分类通知（必要安全/商家/关键交易/法律邮件不可关闭），或直接通过邮件内 `/email/unsubscribe?token=...` 与 RFC 8058 一键退订；也可发起隐私数据导出/删除请求：
   - **账号注销与存量交易闭合**：任何自然人账户均可申请注销（绝不因未完结个人交易永久阻断注销）；受理后立即冻结新增业务并吊销现有会话，**绝不自动取消、完成或篡改存量交易**，在保留依法/防欺诈与原始 `Actor Member` 必要审计的前提下匿名化个人公开资料并向对手方发低泄露中性状态通知（企业唯一在任 `Owner` 自助注销引导先移交/退市返 `409 LAST_MERCHANT_OWNER_CANNOT_DELETE`，法定隐私请求则走冻结接管兜底）。
   - **原邮箱失白名单隐私请求闭合**：提供独立请求入口并完成充分核验，优先通过安全认证会话与受保护短时下载渠道交付，无在线渠道时走人工合规交付，绝不向白名单外邮箱自动发信或允许 OAuth/Worker 绕过；换绑允许域新邮箱必须重新验证。
   - **首次部署受控初始化**：生产空白名单保持 `EMPTY_ALLOWLIST → DENY`，首次上线须经受控运维引导命令 `bootstrap-allowlist` 写入首批允许域名及审计日志并保障首位 `Admin` 邮箱在列。

---

## 5. 非功能与工程要求

1. **模块边界**：V2 扩展至 11 个垂直模块并全部受 ESLint 静态依赖守卫控制，严禁跨模块读写内部数据表。
2. **高并发与幂等**：`Trade Intent` 并发创建与并发接受、意向/交易状态跳转、双盲评价提交、条款版本同意、邮箱域名白名单缓存与 Worker 重试均由 PostgreSQL 约束/行锁与幂等键保护。
3. **隐私与安全**：敏感证件材料加密与最小留存；私密联系方式、`Progress Update`、内部审核笔记、其他用户数据严禁进入公开页、RSC、搜索索引、公共缓存、日志及邮件正文；SMTP 适配器完整支持 MIME `multipart/alternative`。
4. **上线准入门禁**：生产环境在中央邮箱域名白名单未完成有效配置或 `zh-CN` 基础翻译存在缺失时禁止上线放行。

---

## 6. 暂缓锁定的可配置参数清单（严禁源码硬编码默认值）

以下参数必须在架构上设计为可配置项，并由后续运营/法务专项确认最终值：
1. 首发开放及受限国家/地区清单（ISO 3166-1 alpha-2）与各地区最低年龄要求；
2. 中央邮箱域名白名单初始允许域名清单；
3. 个人/企业商家认证第三方服务商、各辖区合规材料清单及具体保存期限；
4. 新认证商家初期及常态发帖频控、成员数量上限；
5. `Trade Intent` 有效期、拒单/撤回/过期后重发冷却期与每日意向限额；
6. `Trade Transaction` 完成确认窗口、`Progress Update` 限频与长度、无活动自动 `Expired` 期限及过期前提醒时间；
7. `Trade Review` 评价提交窗口、双盲超时公开时限与短期重复交易防刷权重规则；
8. 隐私请求处理 SLA 天数、异步导出下载链接有效期及各类数据法定保留天数。
