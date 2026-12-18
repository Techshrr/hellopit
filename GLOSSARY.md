# HelloPit

融合高信息密度讨论秩序与现代高频互动体验的技术社区及轻量交易信息平台。

> **术语层级说明（重要）**：本文档下方保留的是工程与架构层（ADR-0001–ADR-0017、数据库 Schema、服务接口）统一使用的**内部冻结领域标识符**（如 `Tab`、`Node`、`Topic`、`Reply`、`Append`、`Upvote`、`Credit`）。在面向最终用户与管理员的正式简体中文产品界面中，所有展示文案统一遵循 [docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md](docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md) 映射为「**分类 → 版块 → 帖子 → 回复**」等自然中文表述（如 `Tab→分类`、`Node→版块`、`Topic→帖子`、`Append→补充内容`、`Sink→沉底`、`Credit→积分`），严禁将内部英文/枚举术语直接暴露于界面文案。

## Language

### 内容与结构

**Tab**:
顶层内容聚合频道，用于将主题相近的 **Node** 归类展示，供用户按领域浏览。
_Avoid_: 分区、大类、导航菜单、Section、Category

**Node**:
每个 **Topic** 唯一归属的主题容器，决定内容归档边界与讨论语境。
_Avoid_: 板块、标签、Tag、Board、Forum

**Topic**:
发布在单一 **Node** 下的主题讨论串，包含线性排列的 **Reply** 流；仅在可配置编辑窗口内且尚无 **Reply** 时允许作者编辑或撤回（撤回保留必要占位与历史记录），之后锁定原文仅可追加 **Append**。
_Avoid_: 帖子、Post、Thread、文章

**Reply**:
在 **Topic** 下按时间顺序线性编号（`#1`、`#2`…）追加的回复内容；仅在自身可配置编辑窗口内允许作者编辑或撤回（不受后续楼层影响），任何撤回、隐藏或合规清除均采用软删除占位以永久保留楼层编号。
_Avoid_: 评论、Comment、跟帖、Message

**Append**:
附加在已锁定 **Topic** 或 **Reply** 末尾的不可变时间戳补充说明，用于在不篡改原文的前提下补充上下文。
_Avoid_: 编辑、修改、Update、PS、附注

### 交易与排序

**Trade Topic**:
归属在交易类 **Node** 下、附加结构化交易元数据（类型、价格、状态与可选外部联系方式）的特殊 **Topic**，仅限达到 TL3 及以上 **Trust Level** 的 **Member** 发布；正文锁定规则与普通 **Topic** 一致，交易状态在 `Active`（进行中）、`Completed`（已成交）、`Closed`（已关闭）、`Expired`（已过期）与 `Disputed`（争议冻结）间按状态机流转，且状态变更不触发顶帖。
_Avoid_: 商品、Listing、挂单、广告帖

**Sink**:
施加在 **Topic** 上的下沉状态；处于该状态的 **Topic** 即使收到新 **Reply** 也不再顶回首页或列表顶部。
_Avoid_: 隐藏、封贴、Ban、Archive

### 互动与声望

**Credit**:
社区单轨正向声望积分，用于记录 **Member** 的长期活跃度与社区认可度，不具备法币兑换或支付属性。
_Avoid_: 余额、金币、铜币、代币、Balance

**Credit Ledger**:
仅追加、不可篡改的 **Credit** 变动流水账，记录每一笔积分增减的来源、变动值与关联对象。
_Avoid_: 账单、Wallet、交易记录

**Upvote**:
对 **Topic** 或 **Reply** 的单向正向赞同或感谢行为；非 TL0 成员发出的 **Upvote** 会按规则为作者增加少量 **Credit**，TL0 成员的 **Upvote** 仅计赞同数而不产生 **Credit**。
_Avoid_: Like、点赞踩、Reaction、Vote

**Bookmark**:
**Member** 将 **Topic** 收入个人收藏夹以便后续回溯的行为。
_Avoid_: Star、Favorite、置顶

**Watch**:
**Member** 订阅某个 **Topic** 以接收其后续新 **Reply** 通知的关注状态。
_Avoid_: Follow、Subscribe、追踪

**Ignore**:
**Member** 将单个 **Topic** 从个人常规信息流中隐藏的偏好状态，可随时取消，不影响其他成员的浏览视图或全站排序。
_Avoid_: 屏蔽、拉黑、Mute、Block、Sink

### 成员与治理

**Member**:
完成邮箱验证并正式激活的普通社区成员；新激活成员默认从 TL0 起步，其发帖频次、外链及受限社区能力受 **Trust Level** 约束。未验证邮箱账户不具备 **Member** 身份，仅按匿名访客权限浏览公开内容；账户注销后原用户名永久保留禁止冒用，原邮箱可用于重新注册并再次完成验证后从 TL0 起步。
_Avoid_: User、Account、游客

**Trust Level**:
覆盖 TL0 至 TL7 共八级的渐进式信任体系，依据注册时间、有效活跃天数、**Credit**、内容贡献与违规记录自动评估，并允许 **Admin** 在记录 **Moderation Log** 的前提下手动调整；其中达到 TL3 及以上解锁 **Trade Topic** 发布资格。
_Avoid_: 角色、Role、头衔、VIP

**Moderator**:
被授予全站或指定 **Node** 治理权限的成员，在授权范围内负责移动 **Node**、置顶、**Sink**、锁定、设置或解除 `Disputed`、隐藏违规 **Topic**（`Disputed` 状态的 **Trade Topic** 除外）或 **Reply**、脱敏合规内容与临时禁言。
_Avoid_: 管理员、运营、Helper

**Admin**:
拥有最高治理与系统配置权限的超级管理员，负责管理 **Tab**/**Node**、手动调整 **Trust Level**、切换全局开关（如邀请制）与永久封禁。
_Avoid_: Root、Superuser、站长

**Moderation Log**:
仅追加、不可篡改的治理审计记录，完整记载 **Moderator** 与 **Admin** 的每一次治理动作、目标与理由。
_Avoid_: 操作日志、System Log、History

---

## V2 扩展领域语言（已批准基线）

### 商家与授权

**Merchant**:
入驻 HelloPit 的经营主体抽象，分为 **Individual Merchant**（个人商家）与 **Business Merchant**（企业商家）两类；与普通 **Member** 账号及 **Trust Level** 相互独立。
_Avoid_: 店铺、Shop、Seller Account

**Individual Merchant**:
绑定单一经过身份核验自然人的个人商家主体；一名自然人跨账户全平台最多持有 1 个有效主体，严格 1:1 绑定单个 **Member**，不支持团队协作、员工授权或身份转让。
_Avoid_: 个人店铺、小号商家

**Business Merchant**:
代表独立企业或组织的商家主体，支持由 `Owner`、`Trade Manager` 与 `Editor` 构成的三层最小权限团队协作；`Owner` 仅代表平台管理权限，不等同于法律意义上的法定代表人或实际受益所有人。
_Avoid_: 企业店铺、官方商户

**Merchant Verification**:
针对商家个人自然人身份或企业/组织主体真实性的核验流程与当前认证效力状态（申请态：`Draft`、`Submitted`、`UnderReview`、`NeedsInformation`、`Verified`、`Rejected`；经营态：`Verified`、`Expired`、`Withdrawn`、`Suspended`）；绝不自动改变 **Trust Level** 或构成平台交易担保。
_Avoid_: 官方背书、平台担保、VIP 认证

**Merchant Reputation**:
归属于 **Merchant** 主体、基于双方已确认 `Completed` 的 **Trade Transaction** 双向评价生成的公开自述口碑记录；与 **Trust Level**、**Credit** 及 **Merchant Verification** 完全独立。
_Avoid_: 信用分、官方评级、Credit 排行

**Owner / Trade Manager / Editor**:
**Business Merchant** 的三层团队角色：`Owner` 具备主体认证、成员授权、所有权转移与全部交易权限；`Trade Manager` 负责 **Trade Topic**、**Trade Intent** 与 **Trade Transaction**，无权修改主体认证或转移所有权；`Editor` 仅维护商家公开展示资料，**永远无权**访问交易记录、交易意向、交易联系方式或发布 **Trade Topic**。
_Avoid_: 客服、Staff、店铺运营

**Trade Topic（V2 双轨准入增补）**:
在完整保留 V1 `TL3+ Member` 个人身份发布 **Trade Topic** 规则（见上文 V1 术语定义）的基础上，V2 增量支持处于有效 `Verified` 经营态的 **Individual Merchant** 本人或 **Business Merchant** 授权 `Owner` / `Trade Manager`（即使其关联个人账号处于 `TL0–TL2`）明确代表对应 **Merchant** 主体发布 `sell` / `service` / `buy` 类型的 **Trade Topic**；该商家通道严格与社区 **Trust Level** 正交，绝不改变个人 **Trust Level**。
_Avoid_: 认证即送 TL3、商家普通帖混用

### 轻量交易过程

**Trade Intent**:
由非发帖方在 `Active` 状态的 `sell` / `service` / `buy` **Trade Topic** 下发起的交易意向请求（`deal` 不适用）；独立于 **Trade Transaction** 建模，包含初始态 `Pending` 以及 `Accepted`、`Declined`、`Withdrawn`、`Expired`、`ClosedByTopic` 五种不可逆终态，同 **Trade Party** 在同 Topic 下最多同时存在 1 条 `Pending` 意向。
_Avoid_: 订单草稿、购物车、Order

**Trade Transaction**:
由发帖方明确接受 **Trade Intent** 后在同一数据库事务内正式建立的双边轻量交易过程记录，直接进入 `InProgress`，流转于 `InProgress`、`CompletionPending`、`Completed`、`Cancelled`、`Expired` 五态（后三者为不可逆终态）；仅表示平台内交易记录，不做支付、托管或履约核验。
_Avoid_: 支付订单、担保交易、Escrow Order

**Trade Party**:
实际参与某笔 **Trade Intent** 或 **Trade Transaction** 的交易主体（**Member** 个人主体或 **Merchant** 商家主体），与 **Actor Member** 分离；防重、评价归属与权限边界均以主体维度为准。
_Avoid_: 下单用户、账号主体混同

**Actor Member**:
在具体操作中实际代表某个 **Trade Party** 执行点击动作的 **Member** 账号；用于操作权限实时校验与不可篡改审计追踪，严禁同一 **Actor Member** 代表买卖双方完成双向确认。
_Avoid_: 经办人混同主体

**Trade Role**:
在特定 **Trade Topic** / **Trade Transaction** 上下文中的买卖身份（`Buyer` 或 `Seller`），按 `sell` / `service` / `buy` 自动映射，不是全局账户角色。
_Avoid_: 全局卖家角色、Merchant Role

**Progress Update**:
**Trade Transaction** 进入 `InProgress` 后双方可选追加的不可覆盖自述进度说明，仅参与方及企业授权交易成员可见；不改变交易主状态或原 **Trade Topic** 状态、不顶帖、不承载高敏认证凭据、不代表平台核验。
_Avoid_: 物流凭证、官方履约证明、公开 Reply

**Trade Review**:
仅针对双方已确认 `Completed` 的 **Trade Transaction**、在可配置窗口内由参与主体发起的双盲双向自述评价（正向/中性/负向与简短文字）；提交后不可随意改删，被评方仅可追加 1 次公开回复。
_Avoid_: 好评返现、未成交差评、平台评分

### 全球化、合规与邮件治理

**Legal Policy Version**:
以 `(document_type, version, locale)` 发布的不可变法律文档版本，绑定生效日期、修订摘要与内容哈希；重大修订要求关联业务动作前重新确认同意。
_Avoid_: 静默修改条款、无版本静态文本

**Jurisdiction Feature Gate**:
基于 ISO 3166-1 alpha-2 国家/地区代码的可配置地区准入策略，严格区分个人居住地、个人实名地、企业注册地与商家实际经营地；未配置合规策略的地区默认不开放商家认证，IP 仅作辅助风控信号。
_Avoid_: 纯 IP 放行、全球无差别开放

**Privacy Request**:
由已验证身份或受控渠道提交的数据访问、导出、更正、删除、限制处理与隐私投诉请求，按标准化状态流转并在保留合法交易审计记录的前提下履行隐私处理。
_Avoid_: 通用客服工单、任意删库

**Email Domain Allowlist**:
全站强制执行的集中式中央邮箱域名白名单，采用 **Default Deny（默认拒绝）** 策略，经 IDNA、小写与完整域名标准化后精确校验；白名单外域名禁止注册、登录、验证、换绑、邀请与发信等全部邮箱相关操作（仅允许单向退订例外）。
_Avoid_: 黑名单过滤、正则包含匹配、仅注册校验

**Email Preference Center**:
供用户在登录后精细管理可选邮件分类订阅偏好的统一中心（`/settings/notifications/email`），与免登录公开退订页（`/email/unsubscribe?token=...`）及 RFC 8058 一键退订机制协同运行；必要服务与安全通知不可被误关闭。
_Avoid_: 静态退订文字、无生效机制开关

### 加载与交互反馈

**Skeleton**:
内容加载完成前以灰色占位块模拟页面布局的加载方案；仅用于布局可预期的区块（列表、卡片、表格、详情页），`Spinner` 仅保留给无法预测布局的操作反馈（如提交按钮内状态）。
_Avoid_: 占位图、加载动画、Loading、Placeholder 图
