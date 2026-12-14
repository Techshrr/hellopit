# ADR-0013：交易异常举报（仅限社区治理）与 Completed 交易双盲双向评价

- Status: Accepted (V2 Baseline)
- Date: 2026-12-14
- Context: 在纯信息撮合定位下，平台既不能因毫无异常反馈渠道而放任涉诈商家和刷单评价泛滥，也不能将自己定位成在线电商仲裁法庭或受理海量未完成交易的恶意差评。

## Decision

- **交易异常举报（复用 V1 Moderation，不做交易仲裁）**：
  - 纳入 V2 范围，限定为**交易异常举报与社区治理案件**：交易双方及企业授权交易成员可针对全部五态（`InProgress` / `CompletionPending` / `Completed` / `Cancelled` / `Expired`）的具体 `Trade Transaction` 提交结构化异常举报（分类涵盖欺诈、虚假信息、冒充商家、恶意骚扰、身份冒用、违规商品/服务、其他严重违规），关联交易 ID、双方 `Trade Party`、`Actor Member`、相关 `Merchant` 与原始 `Trade Topic`。
  - 严格复用 V1 `moderation` 权限与不可篡改审计体系；Moderator/Admin 仅采取平台治理措施（账号禁言/封禁、商家置为 `Suspended`、公开 `Trade Topic` 标为 `Disputed` 风险警示等）。
  - **严格禁区**：举报提交**不自动改变** `Trade Transaction` 状态；**不增设交易 `Disputed` 状态，不允许将 `Completed` 重新打开**；平台不裁定现实合同责任、付款、退款、交付或赔偿；V2 暂不建设私有证据附件上传系统；举报人仅可查看自身举报的受理状态与处理结果，不可查看内部审核笔记、他人隐私材料或内部讨论。
- **双盲双向 `Trade Review` 与 `Merchant Reputation`**：
  - 仅在 `Trade Transaction` 经双方确认进入 `Completed` 后，于可配置评价窗口内允许 Buyer 与 Seller 各提交 **1 次**评价（按 `Trade Party` 维度归属，含正向/中性/负向、简短文字与交易关联记录）。
  - **双盲公开与不可篡改**：双方提交后同时公开；若仅一方提交，在可配置评价窗口期满后公开，防范先看后报复。提交后不可由普通用户随意修改或删除，被评价方仅可追加 1 次公开回复；违规评价交由 `Moderation` 隐藏或依法清除。
  - **反刷与独立声明**：同对 `Trade Party` 短期内重复交易须进行防刷权重限制（参数可配置）；对商家主体的评价进入对应 `Merchant Reputation`，普通 Member 以个人身份收到的评价保留记录但在 V2 不建立公开 Member Reputation，也不改变 `Trust Level` 或 `Credit`。UI 强制标明评价仅代表交易方个人自述体验，不代表平台核验或担保。

## Considered Options

- **允许交易重新进入 `Disputed` 仲裁流程并开启私有附件证据库**：打破 Q7 五态终态约定并带来重度仲裁法律风险与私有敏件存储负担。
- **对 `Cancelled` / `Expired` 交易也开放评价**：极易导致未成交报复性差评与敲诈勒索。

## Consequences

- V1 `moderation.reports` 需微调以支持 `trade_transaction` 目标类型（拓宽 `target_type` 字段长度并补充交易上下文关联及对举报人可见的状态输出字段），严守不暴露审核内参边界。
- `marketplace` 模块独立承担 `trade_reviews` 与防刷声誉聚合（具体时间窗口与重复降权阈值保持可配置，不在代码中写死未批准数字）。
