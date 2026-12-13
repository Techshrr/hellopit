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
