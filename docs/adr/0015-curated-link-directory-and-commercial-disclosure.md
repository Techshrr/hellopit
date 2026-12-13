# ADR-0015：友情链接、官方合作伙伴和赞助商分开管理与披露

- Status: Proposed
- Date: 2026-12-14
- Context: V2 需要 Link Directory 与合作生态；普通推荐、官方合作和付费赞助具有不同商业含义。

## Decision

- 新增 Link Directory 模块，支持申请、审核、发布、暂停、撤销和健康检查。
- 友情链接不强制互换链接。
- Link Exchange、Official Partner、Sponsor 分开建模和展示。
- Sponsor / Advertisement 必须有清晰披露；联盟链接必须按适用规则披露。
- 所有公开链接仍通过 Link Safety 中间页。
- 链接健康检查在隔离出站 Worker 中运行，校验 DNS/IP、每一跳重定向、协议、响应大小和超时，阻断内网/保留地址。
- 未审核条目不公开；检测失败可进入待复核或暂停，不自动永久删除。

## Consequences

- 需要独立目录分类、审核队列、检查历史、关系披露和 SEO rel 属性策略。
- 赞助收费、广告定价和合同流程不在当前 V2 产品边界内，未来另行决策。
