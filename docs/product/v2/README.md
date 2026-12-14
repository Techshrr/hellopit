# HelloPit V2 官方产品与架构规格文档集

> **文档状态**：已定案基线（对应 Product Discovery Q1–Q17 及三项全局补充专项）  
> **适用基线**：在 HelloPit V1 Modular Monolith（`ADR-0001`–`ADR-0007`）基础上增量演进  
> **全局默认语言**：简体中文（`zh-CN`，默认及唯一缺失翻译回退语言）；English（`en`）为可选切换语言

---

## 1. 文档导航

| 文档 | 核心内容 |
| :--- | :--- |
| [PRD.md](./PRD.md) | HelloPit V2 产品定位、已批准四大核心主干、明确排除项、角色权限、用户旅程、非功能要求与可配置参数清单 |
| [DOMAIN-MODEL.md](./DOMAIN-MODEL.md) | 11 模块上下文地图、`merchant` / `marketplace` / `legal` 聚合实体、状态机、V1 增量迁移表结构、领域事件、数据分类与并发幂等契约 |
| [API-AND-PERMISSIONS.md](./API-AND-PERMISSIONS.md) | `/api/v1/*` 增量资源接口规范、多维权限矩阵、CSRF/安全/缓存/搜索零泄露契约与统一错误码 |
| [EMAIL-TEMPLATE-CATALOG.md](./EMAIL-TEMPLATE-CATALOG.md) | 覆盖 6 大类共 63 项邮件场景（62 个唯一集中模板 ID）的渲染规范、HTML+纯文本与移动端规范、`/settings/notifications/email` 与 `/email/unsubscribe` 设计 |
| [EMAIL-EVENT-MATRIX.md](./EMAIL-EVENT-MATRIX.md) | 双路径投递（路径 A 含明文 Token 直发 + 路径 B Outbox）、事件路由矩阵、必要通知 vs 可选退订、RFC 8058、拦截终态与退信抑制 |
| [EMAIL-DOMAIN-ALLOWLIST.md](./EMAIL-DOMAIN-ALLOWLIST.md) | 全站强制中央邮箱域名白名单（唯一事实源 Default Deny）、IDNA 精确匹配、15 类触点、平台发件域隔离、OAuth 防绕过与退订例外 |
| [RISK-REGISTER.md](./RISK-REGISTER.md) | V2 产品、法律、隐私、安全与架构风险登记册及发布门禁 |
| [DELIVERY-PLAN.md](./DELIVERY-PLAN.md) | V1 能力复用与增量迁移盘点、测试与 CI 验收基线、V2 Milestones/20 任务切片及 63 项邮件场景全覆盖矩阵、旧 GitHub 草案处置提案及 Q1–Q17 追踪矩阵 |
| [DEPLOYMENT-CONFIGURATION.md](./DEPLOYMENT-CONFIGURATION.md) | 正式部署配置清单（16 组配置项类型/来源/审计/上线强阻断门禁）及首次上线 `bootstrap-allowlist` 防自我锁死初始化 Runbook |
| [SPEC-CONSISTENCY-AUDIT.md](./SPEC-CONSISTENCY-AUDIT.md) | HelloPit V2 第二轮独立规格审计报告（覆盖 V1 代码交叉核验、P0/P1/P2 问题清单与修正记录） |
| [FINAL-HANDOFF-REPORT.md](./FINAL-HANDOFF-REPORT.md) | **HelloPit V2 最终规格收口与工程交付总报告（15 章完整交付基线，结论：`READY WITH CONFIGURATION GATES`）** |

### 关联词汇表与架构决策记录（ADR）

- 根目录领域词表：[GLOSSARY.md](../../../GLOSSARY.md)（在 V1 原术语基础上完整追加 V2 词汇）
- V1 冻结 ADR：[ADR-0001](../../adr/0001-modular-monolith-self-hosted-docker.md) – [ADR-0007](../../adr/0007-stateful-sessions-and-mandatory-email-verification.md)（全部继续生效）
- V2 基线 ADR：
  - [ADR-0008](../../adr/0008-globalization-zh-cn-default-and-jurisdiction-gates.md)：全球化基础架构——简体中文默认回退、本地化与地区准入控制
  - [ADR-0009](../../adr/0009-legal-policy-versioning-and-privacy-requests.md)：法律政策不可变版本化、分级同意与隐私请求保留边界
  - [ADR-0010](../../adr/0010-merchant-identity-dual-track-eligibility-and-roles.md)：Merchant 主体建模、正交双轨准入与三层最小权限团队模型
  - [ADR-0011](../../adr/0011-trade-intent-and-transaction-lifecycle-with-party-separation.md)：Trade Intent 与 Trade Transaction 双实体分离、主体防重与五态生命周期
  - [ADR-0012](../../adr/0012-controlled-contact-exchange-without-messaging-module.md)：V2 暂缓站内聊天，实行单笔交易专属受控联系方式交换与进度备注
  - [ADR-0013](../../adr/0013-transaction-anomaly-reports-and-blind-trade-reviews.md)：交易异常举报（仅限社区治理）与 Completed 交易双盲双向评价
  - [ADR-0014](../../adr/0014-centralized-email-templates-unsubscribe-and-domain-allowlist.md)：集中式多语种邮件模板、RFC 8058 退订体系与全站邮箱域名白名单
  - [ADR-0015](../../adr/0015-v2-modular-boundaries-and-v1-api-compatibility.md)：V2 模块边界扩展、既有模块增补与 `/api/v1` 向后兼容

---

## 2. Q1–Q17 及专项核心结论速览

| 编号 | 决策主题 | 核心结论 |
| :--- | :--- | :--- |
| **Q1** | V2 核心主干与剔除范围 | 纳入全球化基础、个人/企业商家、Trade Transaction、完整法律合规；**移出** Giveaway、友链/赞助目录、外链跳转中间页（保留 V1 Markdown 外链安全）、Member Block、签到升级 |
| **Q2** | 商家认证与 TL3+ 关系 | `TL`、`Verification`、`Reputation` 三维正交独立；Trade Topic 采用「TL3+ 个人身份 **或** `Verified Merchant` 商家身份」双轨准入 + 商家反滥用风控 |
| **Q3** | 适用类型与主体分离 | 覆盖 `sell`/`service`/`buy`（排除 `deal`）；非发帖方发起 → 发帖方接受；强制分离 `Trade Party`、`Actor Member`、`Trade Role` |
| **Q4** | Topic 与 Transaction 关系 | 统一 `1:N`；同 `Trade Party` 同 Topic 最多 1 条 `Pending` 意向；Topic 离 `Active` 关闭未决意向但**隔离存量交易**；单笔交易不改 Topic 不顶帖 |
| **Q5** | `Trade Intent` 独立生命周期 | `Trade Intent` 独立实体（`Pending` → 5 不可逆终态 `Accepted`/`Declined`/`Withdrawn`/`Expired`/`ClosedByTopic`），仅 `Accepted` 时同一事务创建正式交易 |
| **Q6** | 正式交易推进与完成确认 | 建单即 `InProgress`（附可选追加式自述 `Progress Update`）；`CompletionPending` 须另一方显式确认才 `Completed`；超时/撤回/退回返回 `InProgress`，绝不推定完成 |
| **Q7** | 单方取消与无活动过期 | `InProgress` 任一方必填原因单方 `Cancelled`；`CompletionPending` 禁直跳取消；基于 `last_meaningful_activity_at` 超时转不可逆 `Expired` |
| **Q8** | 商家主体角色与失效处置 | 个人商家 `1:1` 单自然人无团队；企业商家 `Owner` / `Trade Manager` / `Editor`（Editor 零交易权限）；撤权即时生效且历史操作不失效；区分 `Expired`/`Withdrawn` 与 `Suspended` 存量处置 |
| **Q9** | 交易专属沟通边界 | **暂缓站内聊天/Messaging 模块**，改由 `InProgress` 后双方按单笔交易显式授权交换私密联系方式 + `Progress Update` |
| **Q10** | 交易纠纷边界 | 纳入 V2 但仅做**交易异常举报与平台治理处置**（无交易 `Disputed` 态、不重开 `Completed`、不做资金/履约仲裁、暂不建私有证据附件系统） |
| **Q11** | 交易评价与商家声誉 | 仅限双方确认 `Completed` 后在窗口期提交双盲双向评价；商家评价计入 `Merchant Reputation`；严防短期重复刷单并明示个人体验免责 |
| **Q12** | 商家认证工作流与公开主页 | 申请流（`Draft→Submitted→UnderReview↔NeedsInformation→Verified/Rejected`）与经营态分离；最小公开资料与精确事实核验徽章 |
| **Q13** | 全球化语言与本地化 | **`zh-CN` 默认且为唯一缺失翻译回退语言**，`en` 可选切换；保留 V1 无前缀永久 URL；UTC 存储 + 用户时区格式化；原始 ISO 4217 货币无汇率换算；UGC 不自动翻译 |
| **Q14** | 全球地区准入控制 | 基于 ISO 3166-1 alpha-2 的配置化地区开关；严格分离 4 类地区字段；未配置地区默认禁止商家认证（`403 JURISDICTION_RESTRICTED`），IP 仅作辅助风控 |
| **Q15** | 法律政策版本与同意 | 8 份不可变版本化文档；注册 / 商家入驻 / 首次交易三级显式同意；重大修订触发重签（`409 LEGAL_ACCEPTANCE_REQUIRED`）；严格区分条款、隐私告知、Cookie 与可选 Consent |
| **Q16** | 隐私请求与保留边界 | 标准化认证隐私请求流 + Worker 异步脱敏导出包；清除可识别信息同时保留依法/防欺诈及对手方必要的历史交易与审计记录 |
| **Q17** | 模块边界与 API 策略 | 保留 V1 8 模块 + 新增 `merchant`、`marketplace`、`legal`（共 11 模块全受 ESLint 边界守卫）；增量复用 `/api/v1/*` |
| **专项 1** | 邮件模板目录与事件矩阵 | 集中管理 `zh-CN` 默认（整封模板级回退）/`en` 可选的 63 项场景（62 模板 ID）与双路径路由，补齐 SMTP MIME `multipart/alternative` 与防注入 |
| **专项 2** | 邮件偏好与 RFC 8058 退订 | `/settings/notifications/email` + `/email/unsubscribe?token=...` + 一键退订 + `GET` 只读 `POST` 生效 + 必要安全/服务邮件不可关闭 |
| **专项 3** | 全站邮箱域名白名单 | 中央 Default-Deny 白名单（IDNA 精确匹配、不可绕过、全 15 类触点覆盖、业务入口 + Worker 发货前双重检查、仅保留单向退订例外） |

---

## 3. GitHub 旧草案处置说明

GitHub 上现存的 Draft PR `#43`、Epic `#24` 及草案 Issues `#25–#42` 目前仍属于先前的未批准探索草案。遵循项目规范，它们现阶段**均保持原状未做修改**；关于如何根据本定案基线关停无关草案并重构/新增正式任务的完整方案，见 [DELIVERY-PLAN.md 第 4 节](./DELIVERY-PLAN.md)。
