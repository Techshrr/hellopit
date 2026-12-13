# HelloPit

融合高信息密度讨论秩序与现代高频互动体验的技术社区及轻量交易信息平台。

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


## V2 Domain Terms

### 商家与认证

**Merchant**:
由一个或多个 **Member** 管理的独立个人或企业商业主体；拥有公开商家资料、授权成员和独立认证状态。
_Avoid_: 把 Merchant 等同于 Member、Trust Level 或 Admin Role

**Merchant Membership**:
**Member** 对某个 **Merchant** 的授权关系，包含 Owner、Admin 或 Editor 等受限管理角色。
_Avoid_: 全局账户角色

**Merchant Verification**:
针对明确声明（个人身份、企业注册、网站控制等）的核验结果；只表示对应范围已完成核验，不代表平台担保商品、偿付能力或履约。
_Avoid_: 官方担保、绝对可信

**Verification Evidence**:
商家申请中用于支持核验的私有证明材料，必须具备最小权限、加密、访问审计和保留期限。
_Avoid_: 公开附件、普通媒体文件

### 交易

**Trade Transaction**:
关联一个 **Trade Topic**、由买卖双方自愿建立的独立交易过程记录；不代表平台处理付款、托管资金或验证线下履约。
_Avoid_: 支付订单、担保订单、Wallet Transaction

**Transaction Participant**:
某一 **Trade Transaction** 中明确的 Buyer 或 Seller；参与者权限只对该笔交易生效。
_Avoid_: 全局用户角色

**Trade Review**:
完成的 **Trade Transaction** 参与方提交的交易体验评价；是参与方自述，不代表平台核验付款或交付。
_Avoid_: Credit、Upvote、平台认证评分

**Transaction Dispute**:
围绕单笔 **Trade Transaction** 建立的纠纷案件；平台处理社区治理和平台规则，不裁决资金退款或赔付。
_Avoid_: 官方仲裁、退款工单

### 活动

**Campaign**:
由运营人员创建、具有明确规则版本、资格、地区和时间范围的社区活动。
_Avoid_: 无规则抽奖

**Giveaway**:
免费参与的奖品活动；不得默认要求购买、消耗 **Credit** 或付费增加中奖概率。
_Avoid_: 付费彩票、Credit 下注

**Draw Record**:
记录参与者快照、随机算法版本、随机性承诺和结果的可审计抽奖记录。
_Avoid_: 不透明抽奖结果

### 法律、外链与目录

**Legal Document Version**:
已发布且不可原位覆盖的法律文件版本，具有语言、适用地区、生效时间和修订关系。
_Avoid_: 可随时覆盖的静态页面

**Legal Acceptance**:
**Account** 对某一确切法律文件版本执行的必要接受记录；注册期可在 Member 激活前记录，必须与隐私告知及可选 Consent 区分。
_Avoid_: 同意所有隐私处理

**Privacy Request**:
Member 对个人数据提出的访问、更正、导出、删除或限制处理等请求。
_Avoid_: 普通客服反馈

**Outbound Link**:
由内容、商家或目录条目指向 HelloPit 以外站点的链接，必须经过统一安全跳转策略。
_Avoid_: 任意 URL 重定向参数

**Link Directory**:
经过审核的外部网站目录；友情链接、官方合作伙伴和赞助商关系分别标识。
_Avoid_: 未审核外链集合

**Sponsor Disclosure**:
对付费赞助、广告或商业推广关系作出的清晰披露。
_Avoid_: 伪装成编辑推荐

### 治理

**Moderation Case**:
围绕举报、交易纠纷、商家审核争议或外链风险建立的可审计治理案件。
_Avoid_: 无记录的后台处理

**Appeal**:
用户对某项审核或治理决定请求复核的流程；应记录原决定、复核人、理由和结果。
_Avoid_: 自动撤销原决定
