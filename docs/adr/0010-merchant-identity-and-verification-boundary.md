# ADR-0010：将 Merchant 身份与 Trust Level 分离并采用可审计核验流程

- Status: Proposed
- Date: 2026-12-14
- Context: V1 的 Trust Level 服务于社区行为信任和功能门槛；V2 需要个人及企业商家入驻，二者不能混为一谈。

## Decision

- 新增 Merchant 模块，支持 Individual 与 Business 两种主体。
- Member 与 Merchant 独立建模；一名 Member 可管理多个 Merchant，一个 Merchant 可有多个受限 Membership。
- MerchantMembership 角色至少包括 Owner、Admin、Editor。
- Merchant 状态采用 Draft、Submitted、UnderReview、NeedsInformation、Verified、Rejected、Suspended、Expired、Withdrawn。
- Verification Badge 必须说明核验范围，例如身份、企业注册或网站控制；Official Partner 与 Sponsor 单独建模。
- 首期采用人工审核工作流；验证供应商待选。
- 认证证据私有存储、应用层加密、访问审计和期限清理；优先保存核验结论和外部引用，避免长期保留完整身份证件。
- Verified Merchant 不自动获得 TL3；TL3+ Member 也不自动成为 Merchant。

## Consequences

- 需要 Merchant Owner 转移、团队授权、补件、拒绝、申诉、暂停和续期流程。
- 公开 Merchant DTO 必须排除法律名称、注册编号和核验材料。
- 认证徽章必须避免被误解为平台担保。
- 地区特定证明要求和数据保留必须在地区开放前审查。
