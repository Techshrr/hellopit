# ADR-0010：Merchant 主体建模、正交双轨准入与三层最小权限团队模型

- Status: Accepted (V2 Baseline)
- Date: 2026-12-14
- Context: V1 规定必须达到 `TL3+` 才能发布 `Trade Topic`。V2 引入个人商家（`Individual Merchant`）与企业商家（`Business Merchant`）后，若直接沿用 `TL3+` 门槛将导致刚注册的 `TL0` 认证商家无法发帖；若让认证直接送 `TL3` 又会破坏社区信任体系。此外，旧 V2 草案在企业成员角色与交易数据访问权限上自相矛盾，且未理清商家认证失败、到期、主动退出或被暂停对存量交易记录的影响。

## Decision

- **三维度严格正交独立**：
  - `Trust Level`（社区信任与发言梯度）、`Merchant Verification`（自然人/企业主体验证效力）与 `Merchant Reputation`（交易双方互评口碑）三者完全独立；通过商家认证永不自动提升账户 TL、授予 `Credit` 或社区治理权限（`Moderator`/`Admin`），商家被暂停亦不自动改变 Member 的 TL。
- **Trade Topic 双轨发布准入**：
  - **路径 A（个人社区身份）**：沿用 V1 规则，`TL3+ Member` 可以个人身份发布 `Trade Topic`。
  - **路径 B（认证商家身份）**：拥有有效 `Verified` 状态个人或企业商家的关联 Member（即使本人处于 `TL0–TL2`），可以明确代表该 `Merchant` 身份发布 `Trade Topic`；商家一旦离开 `Verified`，立即收回商家发帖通道（个人若达 `TL3+` 仍可按个人身份发帖，但不得携带失效商家标识）；同时对新认证商家配套独立的商家级/Member 级反滥用频控与人工抽检。
- **两类主体与团队角色分离**：
  - **Individual Merchant**：单一经过身份核验的自然人全平台跨账号最多持有 1 个有效主体，严格 `1:1` 绑定单个 Member，不支持团队邀请、代理授权或转让。跨账号去重严禁对身份证号等敏件做无盐哈希，优先使用身份验证服务商签发的不可逆稳定自然人主体令牌，兜底采用标准化拼接（`v1:<COUNTRY>:<ID_TYPE>:<NORMALIZED_ID>`）经独立 KMS 保护、带 `hmac_key_version` 的 Keyed HMAC-SHA256（支持多版本只读密钥轮换查重，不留存明文证件号重算，核验后按保留规则清除原件）；因合规/违规被 `Suspended` 的自然人严禁通过注销换号或另建账号重新申领个人商家。
  - **Business Merchant**：支持一名 Member 独立关联多个企业主体（数量上限可配置），至少保留 1 名有效 `Owner`（平台内最高管理权，不等同于法定代表人/股东/实际受益所有人）。Owner 转移须经过当前 Owner 身份重认证、目标新 Owner 显式接受并在同一数据库事务内原子切换角色（立即将原 Owner 降级或移出，严防旧 Owner 转移后继续越权），且写全量不可篡改审计；当企业唯一/最后一名 Owner 永久失联时，提供仅限 Admin 在受控线下/工单核验后触发、强制高敏审计留痕的人工恢复机制。团队分为三层：**`Owner`**（全权管理认证、成员、转移与交易）、**`Trade Manager`**（管理企业 Trade Topic、Intent 与 Transaction，无权变更认证主体或转移 Owner）、**`Editor`**（仅维护公开展示资料，**永远无权**访问交易记录、意向、联系方式或发布/修改 Trade Topic）。
  - 成员撤权或离职后权限即时失效，历史操作与原始 `Actor Member` 永久保留不失效、禁止篡改替换，由企业 `Owner` 或其他 `Trade Manager` 接管存量交易与代表商家发布的 `Trade Topic`。
- **申请流与经营态双轨隔离、存量交易保护**：
  - 认证申请流独立建模为 `Draft → Submitted → UnderReview → (NeedsInformation ↔ Submitted) → Verified / Rejected`；
  - 商家经营态锁定为 `Verified` / `Expired` / `Withdrawn` / `Suspended`：
    - `Expired`（认证到期）与 `Withdrawn`（主动退出）：禁止新发帖与接新意向，系统关闭其 `Active` Trade Topic，但**不自动取消已成立的 `Trade Transaction`**，允许继续完成/取消并在界面明示商家状态失效；
    - `Suspended`（违规/涉诈/企业主体注销撤销等暂停）：立即冻结新业务，向存量未完结交易对手方发风险警示，暂停被暂停商家方新增进度更新、完成声明、确认完成、退回或撤回等任何交易推进操作；对手方仍保留查看历史、主动单方取消（`InProgress` 时），以及在既有 `CompletionPending` 下按既定规则确认完成、必填原因退回或撤回的权利；既有 `CompletionPending` 到期由 Worker 照常自动退回 `InProgress`（绝不刷新活动时间、绝不形成状态死锁）。
- **最小公开与数据保护**：公开商家主页展示品牌展示名、主体类型、具体事实核验范围徽章（附非担保免责声明）及经授权公开的信息，默认严禁暴露自然人身份证件/真名或企业税号/注册号/原始材料（法律强制要求或企业主动选择公开除外）。

## Considered Options

- **允许个人商家添加团队助手 / 用单层 `Staff` 统一企业权限**：容易造成实名租借灰产与最小权限失控（公开内容编辑误触私有交易信息）。
- **认证商家自动授予 `TL3`**：污染社区 `TL0–TL7` 体系，造成角色离职与资格撤销时的权限混杂。

## Consequences

- 新增 `merchant` 模块独立承载 `Merchant`、`MerchantMembership`、`MerchantApplication`、`MerchantVerificationCase`、`MerchantEvidence` 与 `MerchantStatusHistory`；`discussion.topics` 增量增加可选归属商家引用以区分发帖代表主体。
- 商家认证敏件存放于独立私有加密存储分区（与公开社区媒体桶完全物理/权限隔离），仅允许通过授权审核后台经短时签名访问，禁止生成长期公开直连 URL 且强制写后台查阅审计；优先留存核验结果、参考 ID 与审计记录而非默认永久保留身份证件/执照原件。
