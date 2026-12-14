# ADR-0011：Trade Intent 与 Trade Transaction 双实体分离、主体防重与五态生命周期

- Status: Accepted (V2 Baseline)
- Date: 2026-12-14
- Context: V1 `Trade Topic`（ADR-0004）仅能表达公开信息状态，无法追踪多个买家意向与各笔双方交割进度；而直接借用重电商多态订单模型会把未达成合意的询盘污染进正式交易记录，并在 `buy` 求购、`deal` 分享与企业多人协作下出现角色错位和防重漏洞。

## Decision

- **交易适用类型与角色映射**：
  - 支持 `sell`（发帖方 = `Seller`）、`service`（发帖方 = `Seller`）与 `buy`（发帖方 = `Buyer`）；`deal` 定位为纯优惠情报分享，**禁止建立 `Trade Transaction`**。
  - 统一采取**非发帖方发起意向 → 发帖方显式接受**方向；对手方须为邮箱已验证且状态正常的 `TL0+ Member`（或有效 `Verified Merchant` 及其授权成员），不要求对手方达 `TL3+`；通过跨维度防自买自卖矩阵严禁同一交易主体、同一 `Actor Member`、同一企业有效成员与自身所属 `Merchant`、或同一自然人跨主体自买自卖。
- **三元主体分离（Party / Actor / Role）**：
  - 每次意向与交易强制分别记录 **`Trade Party`**（实际主体：个人 Member 或 Merchant）、**`Actor Member`**（操作人）与 **`Trade Role`**（Buyer / Seller）；企业由当前具备交易权的 `Owner` / `Trade Manager` 执行操作，不绑定原发帖员工账号。
- **实体分离与 `1:N` 并发关系**：
  - **独立 `Trade Intent`**：发起意向仅写 `Trade Intent`（不计入正式交易数/统计），状态为 `Pending` → 5 个不可逆终态（`Accepted`、`Declined`、`Withdrawn`、`Expired`、`ClosedByTopic`）。同 `Trade Party` 在同 `Trade Topic` 下最多同时存在 **1 条 `Pending` 意向**（防重按主体 ID 而非操作人 ID 校验）；接受时必须通过 `discussion` 公开事务协调契约复核原 Topic 仍为 `Active` 并在全局固定锁序（`topics → trade_details → trade_intents → trade_transactions → trade_completion_claims`）下防止死锁与跨模块直锁内部表（若已存在进行中交易须提示冲突风险并要求确认）、原子更新意向为 `Accepted` 并创建正式 `Trade Transaction`。
  - **`Trade Topic` 联动边界**：原 Topic 离开 `Active` 时立即禁发新意向/禁接意向并将所有 `Pending` 意向自动转为 `ClosedByTopic`（Topic 恢复 `Active` 后旧意向不得自动复活），但**已正式成立的 `Trade Transaction` 不自动取消、不删除、不改状态**；Topic 进入 `Disputed` 时向名下未完结交易参与方发风险警示；单笔交易与进展变更绝不自动修改原 Topic 状态或触发顶帖。
- **`Trade Transaction` 五态极简生命周期**：
  - 仅设 **`InProgress`**（建单即进入，不设冗余 `Accepted`/`Start` 状态，辅以可选不可覆盖的追加式自述 `Progress Update`）、**`CompletionPending`**、及三个不可逆终态 **`Completed`**、**`Cancelled`**、**`Expired`**。
  - **严格双方确认完成**：任一方在 `InProgress` 下发起完成声明进入 `CompletionPending`，仅另一方主体（严禁同一 `Actor Member` 双签）显式确认才进入 `Completed`；声明方撤回、对方必填原因退回、或可配置确认期限届满自动退回均可返回 `InProgress`（超时绝不推定付款或交付）。
  - **单方取消与 `CompletionPending` 保护**：`InProgress` 下任一方必填原因即可立即单方终止记录至 `Cancelled`（界面须明示发起方，明确非现实合同解除或平台裁定）；`CompletionPending` 禁止直接跳转 `Cancelled`，须先返回 `InProgress`。
  - **长期无活动自动 `Expired`**：仅限 `InProgress` 状态依据有效参与方活动时间戳 `last_meaningful_activity_at`（登录/浏览/通知已读/系统 Worker 及确认超时退回均**不刷新**）超时转为 `Expired`，明确仅代表平台记录因长期无活动结束，绝不推定未付款、未交付或交易失败。

## Considered Options

- **将 `Requested` / `Declined` 混入同一张 `Trade Transaction` 表**：使正式交易记录掺杂大量无效请求，并增加状态流转耦合。
- **静默超时自动推定完成（自动收货）或允许任意复开 `Completed`**：违背无资金托管无物流核验的纯信息撮合边界，极易被利用刷单。

## Consequences

- `marketplace` 模块独立拥有 `trade_intents`、`trade_intent_events`、`trade_transactions`、`trade_transaction_events`、`trade_completion_claims`（单笔交易至多 1 条 `Pending` 完成声明的部分唯一约束）与 `trade_progress_updates`。
- 关键并发竞争（多人同时接受、接受与撤回/关帖/过期并发、同一主体并发建单、双端同时确认）全部通过固定跨表加锁顺序、数据库行级锁、条件更新、部分唯一索引与幂等键保障，所有历史状态事件严禁物理删除；时效、冷却与频控阈值保持可配置。
