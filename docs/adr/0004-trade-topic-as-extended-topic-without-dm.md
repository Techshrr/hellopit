# 将交易信息建模为扩展 Topic（Trade Topic），且 V1 不提供站内私信

HelloPit V1 需要支持出售、求购、服务与优惠等轻量交易信息，同时避免引入高复杂度的独立商城或聊天子系统。我们决定将交易信息建模为归属在交易类 Node 下的特殊 Topic（Trade Topic），通过结构化交易元数据扩展，与社区讨论共用同一套线性楼层、检索与治理能力；同时设定 TL3+（TL0–TL7 八级信任体系中）发布门槛，且 V1 不开发站内私信（DM），交易双方通过公开 Reply 及作者自愿提供的外部联系方式（默认仅登录可见，可提高至 TL1+ 可见）完成沟通。

## Considered Options

- **独立交易实体 + 独立留言体系**：数据结构更贴近电商分类信息，但会导致搜索、通知、举报、审计与权限逻辑大量重复。
- **V1 内置站内私信系统**：可减少买卖双方交换联系方式时的外部跳转，但会引入收件箱、防骚扰风控、拉黑与私信举报审核等一整套高维护成本模块，拖慢核心社区交付。

## Consequences

- Trade Topic 继承正文限时锁定转 Append 机制以防事后改价赖账，交易状态按 `Active / Completed / Closed / Expired / Disputed` 状态机流转且不触发顶帖，所有状态变更须留痕审计；`Disputed` 仅由 Moderator/Admin 解除，期间自动锁定 Reply，与普通 Topic 锁定机制明确分离；`Disputed` 状态的 Trade Topic 不适用普通 Topic 隐藏返回 `404` 的规则，必须保留公开警示页面。
- 普通 Topic 移入交易类 Node 不得自动转换为 Trade Topic（须显式转换并校验 TL3+ 与交易元数据）；Trade Topic 不得因普通 Node 移动丢失交易元数据。
- 无站内私信要求严格在 SSR、RSC Payload、REST API、页面预取及公开搜索索引中屏蔽无权访问的外部联系方式，并将私信留待 V2 按需评估。
