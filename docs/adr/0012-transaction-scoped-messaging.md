# ADR-0012：仅为已建立交易意向提供交易专属沟通，不引入全站私信

- Status: Proposed
- Date: 2026-12-14
- Context: V1 ADR-0004 排除站内私信。V2 的交易过程记录若完全依赖公开 Reply 或外部联系方式，双方可能缺少可控的沟通上下文。

## Decision

- 不实现全站任意 Member-to-Member Direct Message。
- 如纳入 V2，Messaging 只为已被 Seller 接受的 Trade Transaction 创建 TransactionConversation。
- 只有 Buyer、Seller 和被授权处理该案件的 Moderator/Admin 可访问。
- 支持文本和受控图片附件；附件进入私有 Media 存储。
- 支持举报、限流、访问审计、保留策略和隐私请求。
- 交易关闭后会话按政策只读或关闭；法律保留例外必须有期限和理由。
- 消息内容不证明支付、交付或合同成立。

## Consequences

- 这是对 ADR-0004 的有限扩展，不推翻“无全站私信”的 V1 决策。
- 如果消息安全、举报、隐私和保留机制未达到上线门槛，V2 首发延后 Messaging，继续使用公开 Reply / 外部联系方式。
