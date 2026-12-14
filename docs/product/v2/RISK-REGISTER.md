# HelloPit V2 风险登记册（RISK-REGISTER）

> **状态**：已定案基线（对应收敛后的 V2 核心范围：全球化 + 商家 + 轻量交易过程/举报/双盲评价 + 法律合规 + 邮件治理与白名单）  
> **说明**：风险等级为当前产品与工程评估结论，涉及全球各地强制法律披露及数据保留天数仍须经具备资质的法律顾问确认。

---

## 1. 重大产品、合规、安全与架构风险矩阵

| ID | 风险描述 | 影响与后果 | 缓解与工程控制措施 | 发布门禁 |
| :--- | :--- | :--- | :--- | :---: |
| **R-01** | **全球法律差异与未开放地区越权入驻** | 商家认证、隐私请求或条款在特定司法辖区触犯当地法规 | 4 类地区字段严格分离（`residence` / `individual_kyc` / `business_reg` / `operating`）；建立配置化 `Jurisdiction Feature Gate`；未配置地区默认禁止入驻（`403 JURISDICTION_RESTRICTED`）；禁止纯 IP 定法律身份 | **P0** |
| **R-02** | **自然人多号重复申领 Individual Merchant 或实名租借** | 黑产通过多账户反复绕过风控、租借实名身份发交易帖 | 自然人跨账户唯一凭证哈希去重（1:1 绑定）；个人商家禁止任何团队授权与转让；为新认证商家设置独立初期发帖频控与人工抽检 | **P0** |
| **R-03** | **Verified 商家或 Completed 交易被误认为官方担保/支付背书** | 用户误以为平台保真、托管资金或代为赔付，引发纠纷追责 | 明确徽章范围仅描述已核验主体事实并强制附免责声明；无支付/托管/退款字段与仲裁流；明确标明 `Progress Update`、`Completed`、`Cancelled`、`Expired` 与 `Trade Review` 均属参与方自述 | **P0** |
| **R-04** | **企业员工撤权/离职与交易权限倒置或历史丢失** | 被撤权员工继续偷看交易联系方式，或 `Editor` 越权接触私有交易，或员工离职丢失企业记录 | `Editor` 在接口与查询层永久屏蔽一切交易/意向/联系方式；撤销 `Owner`/`Trade Manager` 即时校验生效；永久保留原始 `Actor Member` 与 `Trade Party`，由企业有效交易管理员无缝接管 | **P0** |
| **R-05** | **Trade Intent / Transaction 并发双建单、死锁与无限续命** | 多名授权员工同时接受产生重复正式交易，反向加锁引发 `40P01` 死锁，或借无意义 `Progress Update` 无限延迟过期 | 经 `discussion` 公开事务契约与全系统固定锁序（`topics→trade_details→trade_intents→trade_transactions→trade_completion_claims`）彻底防死锁与越界直锁表；PG 主体级部分唯一索引 + `transaction_id` 唯一 + `claims` 单 `Pending` 唯一约束；`CompletionPending` 超时自动退回不刷新 `last_meaningful_activity_at`；`Progress Update` 严格限频 | **P0** |
| **R-06** | **私有交易联系方式 / 认证材料 / 审核笔记越权泄露** | 私密邮箱/Telegram、身份证件或举报审核内参漏入公开页、Search、RSC、公共缓存或邮件正文 | 严格 `Cache-Control: private, no-store`；搜索索引零收录；邮件正文只提供受控登录入口链接绝不打印私密联系方式与 `Progress Update` 正文；后台下载强制短时签名与访问审计 | **P0** |
| **R-07** | **交易完成评价刷单、恶意报复与未成交差评** | 同一商家小号自买自卖刷高 `Merchant Reputation`，或先看对方差评再报复 | 严格仅限 `Completed` 交易；联合检查 Member 与 Merchant 关系防自买自卖；双盲同步/过窗公开；短期内同对 `Trade Party` 重复交易做声誉权重降权/限制 | **P1** |
| **R-08** | **中央邮箱域名白名单双源漂移、OAuth 绕过或错配锁死生产** | 在 `accounts` 存状态列造成增删域名漂移；OAuth/密码重置绕过；发件域误被用户白名单拦截；空白名单上线 | 确立中央白名单为**唯一事实源**（移除 `accounts` 冗余状态列）；严格隔离平台 `MAIL_FROM` 发件域与用户收件域；统一 IDNA 顺序 + 禁 IP 字面量/空标签 + 防 `notgmail.com` 子串绕过；封堵 OAuth 三路径与密码重置前校验；Business/Worker 双校验且空白名单阻断上线 | **P0** |
| **R-09** | **扫描器预取误退订、明文 Token 落 Outbox 或拦截态死循环** | 安全扫描器 GET 触发退订；验证/改密明文 Token 写入 `outbox_events`；Worker 对白名单拦截/退订邮件反复重试进死信 | `GET` 严格只读仅 `POST` 生效退订；含明文 Token 认证邮件走内存直发网关（**禁入 Outbox**）；Worker 命中拦截/退订/硬退信抑制写 `email_deliveries` 终态后正常返回（**禁重试/进死信**）；`SmtpMailAdapter` 补防 CRLF 注入与 `multipart/alternative` | **P0** |
| **R-10** | **i18n 缺失翻译静默回退英文或跨语种缓存串号** | 英文版本漏翻导致出现英文混杂或缺失键报错，或公共缓存把英文页面误发给中文默认访客 | 严格设定 `zh-CN` 为默认及唯一缺失回退语言；CI 自动拦截缺失 `zh-CN` 基础词条/未定义键/坏占位符；公开缓存显式纳入语言维度的 Vary 隔离 | **P1** |
| **R-11** | **隐私删除权与对手方/平台法定留存冲突** | 恶意用户提交 GDPR 删除请求企图彻底擦除涉诈交易历史与审计日志 | 建立明确 `RetentionRule`：清除多余直接 PII 并匿名化公开资料，但依法及基于对手方完整性和审计安全继续保留假名化交易记录与审计日志，在回复中告知保留依据与期限 | **P0** |
| **R-12** | **V1 Schema 字段兼容性、迁移锁表与 11 模块循环依赖腐蚀** | `reports`/`moderation_logs`/`purge_tombstones` 的 `target_type` 容纳不下 `trade_transaction` 等新类型；`identity↔notification` 环形依赖；加列锁死生产表 | 统一扩宽相关 `target_type` 至 `varchar(32)`（元数据级操作+`lock_timeout`）；严格遵循 `Expand-Contract` 五步迁移顺序与 `NOT VALID` 校验；确立 11 模块有向 DAG（`EmailDispatchPort` + Outbox 破环）并写入 `eslint.config.mjs` | **P1** |

---

## 2. V2 上线强门禁（Release Readiness Gate）

任何 V2 模块开放生产服务前，必须满足全部条件：
1. **默认语言与词条完备**：`zh-CN` 全量基础词条、法律文本与 63 项邮件场景模板经 CI 100% 校验无缺失；
2. **中央邮箱域名白名单就绪**：生产环境已完成经产品确认的有效白名单配置（非空），Default Deny 与双端拦截通过测试；
3. **法务文本与地区配置审定**：8 份不可变法律文档中文/英文版及首发开放地区名单由产品与专业法务配置生效；
4. **安全与隐私零阻断**：P0/P1 安全渗透（越权、`Editor` 零交易访问、私密联系方式/证据零泄露、RFC 8058 GET 无副作用、XSS/CSRF/IDNA 绕过）全量自动化跑绿；
5. **增量迁移回滚演练**：空库及带 V1 历史数据副本（含既有 `topics`、`trade_details`、`reports`、`accounts`）迁移演练无数据丢失或破坏性锁表。
