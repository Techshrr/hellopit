# ADR-0011：将 Trade Transaction 建模为独立于 Trade Topic 的交易过程记录

- Status: Proposed
- Date: 2026-12-14
- Context: V1 Trade Topic 是公开交易信息。单个 Topic 可能对应多个买家意向，不能把 Topic 的状态当成某一笔双方交易的履约状态。

## Decision

- V1 Trade Topic / TradeDetails 继续表示公开交易信息。
- 新增 Marketplace.TradeTransaction，关联一个 Trade Topic，并固定 Buyer、Seller（Seller 可代表 Member 或 Merchant）。
- 一条 Trade Topic 可关联多笔 Transaction。
- Transaction 状态为 Requested、Accepted、Declined、InProgress、CompletionPending、Completed、Cancelled、Expired、Disputed。
- 一方声明完成进入 CompletionPending；另一方确认后才 Completed。Completed 仅可在可配置的完成后争议窗口内由案件流程重新进入 Disputed；窗口结束后不再改变交易完成状态。
- 超时不得推定付款或交付完成。
- TransactionEvent 追加记录状态变化、操作者、理由和时间。
- Transaction Disputed 与 V1 Trade Topic 的公开 Disputed 状态分离；案件处理可建议 Moderator 复核公开 Topic，但不自动映射。
- 不提供站内支付、余额、资金托管、退款、提现、担保或赔付；交易资金和履约均在平台外由双方自行安排。
- Credit 不可用于交易结算或抽奖。

## Consequences

- 不批量为历史 Trade Topic 伪造 Transaction。
- 需要双边参与者权限、状态机、幂等、审计、过期和纠纷集成测试。
- UI 和法律声明必须明确 Transaction 是双方自述记录，不是平台核验的付款/交付凭证。
