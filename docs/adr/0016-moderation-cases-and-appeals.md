# ADR-0016：统一扩展案件、证据访问和申诉治理流程

- Status: Proposed
- Date: 2026-12-14
- Context: V2 增加商家认证、交易纠纷、评价、活动和外链举报；单纯在各模块增加孤立 Admin 按钮会造成治理口径不一致。

## Decision

- Moderation 扩展统一 Case / Evidence Access / Decision / Appeal 工作流。
- 案件保留来源类型和领域对象引用；业务模块仍拥有自己的业务数据。
- 证据存储私有化；案件参与者和指定审核人按最小权限读取。
- 处理决定包括内容治理、账户限制、商家状态调整、活动暂停、链接阻断或无违规结案。
- 交易纠纷处理不包括资金裁决、退款或赔付。
- 申诉由不同审核人复核为优先原则；无法分离时必须记录原因。
- 每个决定有理由、操作者、时间、策略版本和可见性级别。
- Moderation Log 不复制证据正文或敏感原文；依法清除内容时保留不含敏感数据的最小审计记录。

## Consequences

- 需要案件访问矩阵、证据下载审计、申诉状态机和跨模块公开 Service。
- 禁止 Moderation 直接跨模块写入 Merchant、Marketplace、Campaign 或 LinkDirectory 内部表。
