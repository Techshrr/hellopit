# HelloPit V2 产品需求规格（PRD）

> 状态：Draft for review  
> 产品：HelloPit  
> 基线：V1 Modular Monolith  
> 目标：全球用户  
> 固定边界：纯信息撮合；不做站内支付与托管；个人及企业商家均可入驻。

## 1. 产品定位

HelloPit V2 是一个以高信息密度技术社区为基础，扩展商家生态、轻量交易记录、活动运营和安全外链能力的全球化社区平台。

V2 不把 HelloPit 转型为电商平台或支付中介。平台提供内容、身份、交易过程协作和社区治理工具；买卖双方在平台外自行选择支付、交付和履约方式，并自行承担相应合同与交易责任。

## 2. 产品目标

### 2.1 目标

- 保留 V1 的高质量讨论秩序和 TL3+ Trade Topic 发布门槛。
- 建立独立的个人/企业 Merchant 身份及可审计认证流程。
- 将公开 Trade Topic 与双方实际交易过程分离，建立 Trade Transaction。
- 支持交易双方确认、取消、评价、纠纷提交和治理记录。
- 建立全球可用的 Legal Center、隐私请求和政策版本管理。
- 建立免费参与、可审计的 Giveaway 活动能力。
- 建立安全外链跳转中间页和经过审核的 Link Directory。
- 让界面、日期、时间、通知、活动和商家资料支持多语言与地区格式。
- 将商家审核、活动、友链、赞助披露和纠纷处理纳入统一 Admin Console。

### 2.2 非目标

明确不做：

- 站内支付、收款、付款链接代收、退款、提现、结算、账户余额或资金托管。
- 平台担保、托管交易、资金赔付或对线下履约作真实性保证。
- 以 Credit 兑换现金、商品、抽奖次数或交易折扣。
- 面向所有用户开放的通用私信系统；如纳入 V2，只提供与有效交易意向关联的交易专属沟通。
- 无审核的商家目录、友情链接或合作伙伴徽章。
- 以付费抽奖、购买抽奖机会或消耗 Credit 参与抽奖为默认模式。
- 自动将普通 Member 或 TL 等级转化为商家认证。
- 在没有地区法律审查的情况下全球无差别开放商家认证、Giveaway 或推广活动。
- 旧 ByteMoot 数据迁移；ByteMoot 已废止，V2 不导入旧账户和交易数据。

## 3. 用户与角色

| 角色 | 目标与权限边界 |
|---|---|
| Visitor | 浏览公开 Topic、公开商家资料、公开活动和 Link Directory；不能执行 Member 操作 |
| Unverified Account | 按 V1 规则降级为匿名访客视图；不得读取私有资料或执行 Member 操作 |
| Member | 参与社区互动；TL 仍决定社区能力和 Trade Topic 发布资格 |
| Individual Merchant Owner | 管理个人商家资料、认证申请、商家发布内容及受控团队权限 |
| Business Merchant Owner | 代表企业主体管理商家资料、认证和授权成员 |
| Merchant Staff | 仅在被授权范围内管理商家资料；不得修改法律主体和所有权 |
| Buyer / Seller | 某一 Trade Transaction 中的交易参与者，不是全局角色 |
| Moderator | 在授权范围内治理内容、交易举报和争议案件 |
| Admin | 管理全局配置、法律文件、商家审核、活动、链接目录和权限 |
| Campaign Operator | 受限运营角色，可管理活动但不能修改抽奖审计记录或平台法律政策 |
| Legal / Privacy Operator | 受限处理法律版本与隐私请求；默认不获得无关的社区内容管理权限 |

**关键不变量：**
- Trust Level 与 Merchant Verification 独立。
- TL3+ 允许发布 Trade Topic，不代表自动获得 Merchant 徽章。
- Verified Merchant 不自动获得 TL3，也不绕过社区内容规则。
- Buyer / Seller 是 Transaction 内的参与者关系，不是账户全局角色。
- Official Partner、Verified Merchant、Sponsor 是不同的声明和徽章，不得混用。

## 4. 全球化基础能力

### 4.1 语言

- 建立可扩展 i18n 基础设施，不在组件中硬编码用户可见字符串。
- 建议首批提供 English 与简体中文；其他语言按运营能力逐步增加。
- 匿名用户按浏览器语言协商，用户可手动切换；已登录用户可保存偏好。
- 缺少翻译时回退到 English，不得显示空字符串或混杂的半翻译页面。
- 用户生成的 Topic、Reply、Merchant Description 不自动翻译、不改变原文；后续可单独增加机器翻译并明确标识。
- 法律文件必须按版本和语言关联；翻译不一致时应标明具有法律效力的控制文本及其适用地区，具体规则经法律顾问确认。

### 4.2 日期、时间与地区

- 所有时间戳以 UTC 保存。
- Member 可设置 IANA Time Zone；页面、通知、活动开始/结束时间按用户时区展示。
- 不使用服务器本地时区计算业务日期。
- 每日签到按账号当前有效时区计算本地业务日期，并以唯一约束和最短间隔防止通过修改时区重复领取；时区变更应有冷却或次日生效规则。
- 活动时间、截止时间、抽奖时间必须同时展示明确时区或用户本地时间。
- 夏令时切换、跨日、闰日和时区变更必须有确定性测试。

### 4.3 货币与地区

- 价格采用 ISO 4217 货币代码，保留精确十进制金额；不做实时汇率换算，不显示伪造的统一估值。
- V1 已有 CNY、USD、HKD、EUR、JPY 继续兼容；新增货币需通过配置与测试。
- 价格展示遵循 locale 格式，但存储值和币种不因用户地区变化。
- 地区限制、年龄要求、商家验证方式、Giveaway 资格和法律条款可按 jurisdiction 配置。
- “全球目标市场”不代表所有功能在所有司法辖区自动可用；未完成地区审查的高风险功能必须保持关闭。

## 5. 功能需求

### 5.1 Legal Center 与用户权利

**目标：** 将法律页面从静态内容升级为有版本、有生效日期、有接受记录、有隐私请求处理流程的正式模块。

最低法律文件类别：
- Terms of Service
- Privacy Policy
- Community Guidelines
- Acceptable Use Policy
- Marketplace / Trading Policy
- Marketplace Disclaimer
- Cookie / Similar Technologies Notice（按适用地区启用）
- Intellectual Property / Copyright Notice
- Copyright Complaint & Counter-Notice Process
- Account & Data Deletion Policy
- Merchant Terms / Merchant Rules
- Giveaway / Campaign Official Rules
- External Link & Link Directory Policy
- Advertising / Affiliate / Sponsorship Disclosure

要求：
- 文件具有稳定 slug、文档类型、版本、语言、jurisdiction、发布状态、生效时间、替代版本和修订摘要。
- 历史版本不可被静默覆盖；更正必须形成新版本。
- 将“必须接受的合同条款”“隐私告知已阅”和“可选追踪/营销同意”分开记录；不得将可选 consent 捆绑进 Terms acceptance。
- LegalAcceptance 绑定 Account 与确切 LegalDocumentVersion；注册期可由尚未激活的 Account 接受，邮箱验证激活后沿用同一 Account 记录。
- 对重大条款更新要求重新接受；一般文字修订不应无差别强制重新接受。
- 注册、登录后首次进入、商家申请、活动报名等流程只在确有法律依据和业务必要时要求对应确认。
- 法律文件支持地区与语言适用性；缺少适用文件时阻止相关功能，而不是默认接受其他地区版本。
- 提供个人数据访问、更正、导出、删除和隐私投诉请求入口。
- 申请处理状态可追踪；敏感请求需重新认证；审计记录不复制证件或隐私正文。
- 法律文案必须经目标地区法律顾问审阅；产品规格不是法律意见。

### 5.2 Merchant 商家生态

**目标：** 支持个人商家和企业商家建立独立于个人社区身份的商家档案。

商家能力：
- 一名 Member 可管理多个 Merchant；Merchant 可有多个经授权成员。
- Merchant Type：Individual / Business。
- 个人商家资料与企业商家资料采用不同字段和证明要求。
- 商家公开档案：名称、Logo、简介、类别、地区、服务范围、网站、公开联系方式、状态和验证徽章。
- 企业法律名称、注册编号、证件和申请材料默认私有，不进入公开页面、搜索索引、日志或通知正文。
- 商家成员角色至少包括 Owner、Admin、Editor；Owner 转移必须有重新认证和审计。
- Merchant 状态：Draft、Submitted、NeedsInformation、UnderReview、Verified、Rejected、Suspended、Expired、Withdrawn。
- 认证声明必须细化：Identity Verified、Business Registration Verified、Website Control Verified、Official Partner、Sponsor。只有实际完成对应核验才能显示对应徽章。
- 认证有审查人、审查时间、范围、依据、有效期和复核时间。
- 支持补件、拒绝原因、申诉、暂停、撤销和重新认证。
- 认证材料使用私有对象存储、应用层加密、最小权限、短时访问链接、下载审计和保留期限。
- 首期采用人工审核工作流；身份验证供应商和企业注册数据源待选，不把未经验证的外部 API 作为事实来源。
- 尽可能只保存核验结论和供应商引用，不长期保留完整身份证件；如确需保存，必须完成地区法律审查、加密和自动清理设计。

发布规则：
- 普通 Member 仍可按 V1 TL3+ 规则发布 Trade Topic。
- 商家专属主页、商家目录和商家身份徽章仅对符合对应审核状态的 Merchant 开放。
- 认证不是平台对商品质量、偿付能力、合法经营或交易履约的担保。

### 5.3 Marketplace 与 Trade Transaction

**核心区分：**
- Trade Topic：公开的交易信息，沿用 V1 Topic / TradeDetails。
- Trade Transaction：买卖双方自愿建立的交易过程记录，必须有明确参与双方。
- Transaction 记录不证明资金已支付，也不证明货物已交付。

交易信息扩展：
- 类型：Sell、Buy、Service、Deal。
- 价格：Fixed、Negotiable、ContactForPrice、Free；金额和 ISO 4217 币种分离。
- 商品/服务描述、地区、服务范围、商品状态、数量、可用性、交付方式和售后说明按类型启用。
- 允许普通 TL3+ Member 发布；可关联 Merchant，但不能强制所有交易都来自 Merchant。
- 不得将线下支付凭证、银行卡资料或支付账号作为平台交易完成的必需字段。

Transaction 生命周期（建议状态）：
- Requested：买方发起交易意向。
- Accepted：卖方接受意向。
- Declined：卖方拒绝。
- InProgress：双方确认继续交易。
- CompletionPending：一方声明履约完成，等待另一方确认。
- Completed：双方均确认完成。
- Cancelled：双方流程结束但未完成。
- Expired：长期未响应或未推进，按明确规则关闭。
- Disputed：该笔 Transaction 有待处理争议。

规则：
- 一笔 Transaction 固定一个 Buyer、一个 Seller；Seller 可以是 Member，也可以代表 Merchant。
- 建立 Transaction 前必须由卖方接受请求；不得由任一方单方面给另一方创建已接受交易。
- 双方可在状态允许时取消；所有状态转换必须写入追加式 Transaction Event。
- 完成必须由双方确认；一方标记完成只进入 CompletionPending。
- 已 Completed 的交易仅可在可配置的完成后争议窗口内由案件流程重新进入 Disputed；窗口过后仍可举报内容/账户违规，但不再改变交易完成状态。
- 超时不得自动推定已付款或已交付；超时只可转为 Expired / 需要人工处理。
- 任何一方可在允许阶段发起 Dispute；纠纷案件与 Transaction 状态分离建模。
- Trade Topic 的 Disputed 是公开信息风险标记；Transaction Disputed 是单笔交易流程状态，二者不可自动等同。
- 一笔 Trade Topic 可关联多笔 Transaction；不能将公开 Topic 的 Completed 状态误当作所有买家都已完成交易。
- Transaction 状态变化不得触发 Topic 顶帖。
- 平台不提供支付、托管、退款、资金仲裁或赔付。

### 5.4 交易专属沟通

- 不开发全站任意用户 Direct Message。
- 建议提供与已接受 Transaction 关联的 Conversation。
- 仅 Buyer、Seller 和经授权处理案件的 Moderator/Admin 可按权限访问。
- 交易请求被拒绝、取消或过期后可按策略只读或关闭。
- 支持文本及受控图片附件；禁止任意文件。
- 提供举报、屏蔽、限流、消息保留策略和证据导出流程。
- 交易沟通不等于平台担保；不得把私信内容作为支付或履约真实性的自动证明。
- 若 V2 首发周期无法完成消息安全、隐私和治理要求，交易流程先使用公开 Reply / 外部联系方式，Messaging 延后，不得为了赶进度上线无治理私信。

### 5.5 纠纷、证据与申诉

- 买卖双方可对一笔 Transaction 创建纠纷案件。
- 纠纷类型包括未交付、描述不符、服务未完成、疑似欺诈、骚扰、冒充商家、其他。
- 双方可提交说明和证据；证据访问仅限案件参与方和授权审核人员。
- 证据上传采用 Media 安全基线并增加敏感资料提示、私有存储、访问审计和保留策略。
- 案件状态：Open、AwaitingOtherParty、EvidenceRequested、UnderReview、Resolved、Closed、Appealed。
- 处理结果可包括平台内容治理、商家状态调整、账户限制、警示或无违规结案。
- 平台不得承诺退款、赔付、追回款项或对线下合同争议作具有法律效力的裁决。
- 交易纠纷可触发对公开 Trade Topic 的风险复核，但不自动将其隐藏或冻结；需按治理规则由授权人员决定。
- 用户可对平台治理决定提出申诉；案件处理人与原始决定应保留审计链。

### 5.6 Trade Review 交易评价

- 仅已 Completed 且双方身份明确的 Transaction 可以评价。
- Buyer 和 Seller 各最多提交一份评价；可分别评价沟通、描述准确性、交付体验和总体体验。
- 评价必须关联 Transaction，不允许仅凭 Merchant 页面自由制造“已交易”评价。
- 评价必须标识为参与方自述，不声称平台验证了付款或实物交付。
- 支持举报、申诉、商家公开回复、合规隐藏和审计。
- 商家综合评分与 Member Trust Level、Credit、Upvote 分离。
- 不允许商家购买评价、以奖励换好评或由商家控制删除负面评价。

### 5.7 Campaign & Giveaway

- Admin / Campaign Operator 创建活动、规则、奖品、资格、开始/结束时间、名额、地区和兑奖期限。
- 默认采用免费参与；不购买、不充值、不消耗 Credit、不付费增加中奖概率。
- 参与资格支持 Member 状态、注册时间、TL、地区和年龄门槛；规则必须在报名开始前公开并锁定版本。
- 一人一份有效 Entry，除非活动规则明确允许多次免费参与；重复账号、机器人和操纵行为需要风控。
- 报名开放前先发布随机种子哈希承诺；报名截止后锁定参与者快照；使用密码学安全随机源生成并安全保管种子，以固定版本算法结合种子和快照哈希计算结果；开奖后按规则公开种子和可复算证明，不得在看到参与名单后选择种子或静默重抽。
- Admin 不得在抽奖后静默修改名单或结果；更正必须产生可审计事件。
- 中奖者需在期限内确认领取；逾期递补必须遵循活动规则。
- 奖品发放记录只记录状态与必要凭证，不采集无关支付信息。
- 活动必须按地区启停；无法确认活动在某司法辖区合法时不得向该地区开放。
- 活动规则、税费、物流、进口限制、年龄要求、隐私和奖品履约由活动主办方与平台按适用法律明确。
- 禁止把付费抽奖或 Credit 下注设计为默认功能；任何改变必须重新进行法律与产品评审。

### 5.8 Link Safety 外链安全跳转

- 用户内容中的外链统一经过安全跳转中间页。
- 目标地址必须由服务端签发的不可篡改 token 表示；禁止直接接受任意 url query 参数作为跳转目标。
- 只允许 HTTP/HTTPS；拒绝 javascript、data、file、vbscript 等危险协议、凭据嵌入 URL、控制字符和无效主机名。
- 页面显示规范化目标域名、完整地址、外部网站提示和返回入口。
- IDN 域名同时进行安全显示与 punycode 审查，防止同形字符欺骗。
- 不在服务端代理抓取目标内容；跳转日志采用数据最小化。
- 对已知恶意域名可阻止或警告；威胁情报供应商尚未选型。
- 对本地、私有、回环、链路本地和保留 IP 字面地址进行拒绝；不声称仅靠静态检查即可完全消除 DNS rebinding 或钓鱼风险。
- 用户可报告恶意链接；管理员可封禁域名、撤销链接令牌和隐藏违规内容。
- Affiliate / Sponsored 链接必须明确披露，不得伪装成普通编辑推荐。

### 5.9 Link Directory、Partner 与 Sponsor

- 用户可提交网站申请进入 Link Directory。
- 申请包含名称、规范 URL、Logo、简介、类别、联系人和关系类型。
- 管理员审核后才公开；状态包括 Pending、Approved、Paused、Rejected、Removed。
- Worker 定期检查链接可用性；检查器必须在隔离出站环境运行，解析 DNS 并拒绝私有/保留地址，逐跳检查重定向，限制超时、响应体大小和内容类型，避免 SSRF。
- 友情链接不强制互换链接；不得以未披露的付费关系冒充自然推荐。
- Link Exchange、Official Partner、Sponsor 分开建模和展示。
- 赞助位必须标识 Sponsored / Advertisement；联盟链接必须按适用规则披露。
- 目录条目有审核记录、检查时间、状态原因、申诉和撤销机制。
- 外链跳转安全规则同样适用。

### 5.10 Engagement 与社区安全增强

- 升级签到：本地日期、历史日历、连续签到、奖励配置和防时区切换重复领取。
- Credit 仍是不可兑换、不可转让、不可购买的社区声望记录；抽奖 Entry 不消耗 Credit。
- 完善 Member Block：隐藏被屏蔽用户内容、限制互动和通知，并明确公开内容、管理审查及交易案件中的例外。
- Member Block 不等同于 Moderator 禁言或封禁。
- 举报中心增加处理状态、补充材料、决定说明和申诉入口。
- 商家、交易、活动和外链的风控事件接入 Moderation 的公开治理 Service，不跨模块直接写表。

### 5.11 Admin Console

统一后台至少包含：
- Legal：文件版本、发布、生效时间、接受记录、隐私请求。
- Merchant：申请队列、材料访问、审核、补件、暂停、申诉、续期。
- Marketplace：交易风险视图、纠纷案件、评价举报。
- Campaign：活动配置、参与者快照、抽奖、中奖和兑奖记录。
- Link Safety：恶意域名、跳转异常、举报与阻断。
- Link Directory：友链审核、检测状态、Partner / Sponsor 关系。
- Moderation：案件队列、证据访问、治理决定、申诉。
- System：地区功能开关、语言、时区、活动阈值和保留策略。
- 所有敏感后台操作必须权限分离、强制理由、追加审计、可追溯操作者；证件查看和证据下载单独记录。

## 6. 关键用户旅程

### 6.1 个人/企业商家入驻

Member → 选择 Individual / Business → 填写资料 → 提交最小必要证明 → UnderReview → 补件或审核通过/拒绝 → Verified Merchant → 创建公开商家主页 → 管理授权成员。

### 6.2 交易从公开信息到双方确认

TL3+ Member 发布 Trade Topic → Buyer 发起意向 → Seller 接受 → 创建 Trade Transaction → 双方沟通与线下自行履约 → 一方标记完成 → 另一方确认 → Completed → 双方可评价。

### 6.3 交易纠纷

交易参与方提交纠纷 → 对方收到通知 → 双方提交证据 → Moderator 审查 → 平台治理决定 → 可申诉 → 结案。平台不处理款项和退款。

### 6.4 Giveaway

运营者建立活动 → 法律规则和地区审查 → 发布锁定版规则 → 符合条件用户免费报名 → 报名结束锁定快照 → 可审计抽奖 → 公布中奖结果 → 中奖者确认 → 记录奖品发放。

### 6.5 外链访问

用户点击外链 → 服务端校验签名目标 → 显示域名和风险提示 → 用户明确继续 → 302 跳转。用户可返回或报告。

## 7. 产品成功指标

指标只用于评估产品，不作为自动惩罚用户的唯一依据：

- Merchant：申请完成率、审核周期、补件率、复核/撤销率。
- Marketplace：有效交易意向率、接受率、双方确认完成率、纠纷率、重复/欺诈举报率。
- Reviews：完成交易后的评价覆盖率、评价举报率、异常评价比例。
- Campaign：合格报名数、重复/欺诈 Entry 率、兑奖完成率、申诉率。
- Link Safety：中间页成功率、恶意链接拦截量、误报率、用户报告处理时间。
- Link Directory：审核周期、链接健康率、失效条目处理时长。
- Legal / Privacy：重大政策接受完成率、隐私请求响应时间、逾期请求数。
- Global UX：语言覆盖、翻译缺失率、时区/日期相关错误、各地区关键流程完成率。

不得将签到频次、Credit 增长或交易金额（平台并不处理）当作单一增长目标。

## 8. 非功能要求

- 模块边界遵循 ADR-0006；每个新模块拥有自己的 Schema、Service、API 和测试。
- 核心写操作使用事务、唯一约束和幂等键。
- 认证材料、纠纷证据和私信附件默认私有对象存储。
- 日志、分析、SSE、搜索索引、缓存和错误追踪不得泄漏法律主体信息、认证材料、私密联系方式或证据正文。
- 管理员访问敏感材料必须有明确目的、权限和审计。
- 所有用户可见页面支持键盘操作、语义化结构、对比度和移动端响应式。
- 外链跳转、链接检测、文件处理和随机抽奖均有独立安全测试。
- Worker 任务支持幂等、重试、退避、死信/人工复核和优雅停机。
- 对新模块设置 feature flag，支持按地区和用户群渐进启用。

## 9. 上线门禁

任何模块公开上线前必须满足：
- 产品规则、法律文件和目标地区审查完成。
- 权限矩阵和数据分类通过安全审查。
- Migration 在空库和 V1 现有数据副本上验证。
- 单元、真实 PostgreSQL/Redis 集成、HTTP、安全负向、Worker 和 Playwright 测试通过。
- 日志、备份、恢复、数据保留和用户支持流程准备完成。
- 管理后台审计与紧急关闭开关可用。
- 不存在未处理的 P0/P1 安全或隐私问题。
- 未经明确授权不得部署生产。

## 10. 待决事项

以下事项不能由开发者自行编造默认值：
- 首发开放国家/地区及受限地区名单。
- 首发语言的最终范围及默认语言策略。
- 各地区最低年龄与 Giveaway 资格。
- 个人身份与企业主体验证的供应商、数据来源及可接受证明。
- 认证材料、交易消息、纠纷证据、日志和法律接受记录的具体保留期限。
- Transaction 请求、沟通和未确认完成的超时阈值。
- 交易私信是否进入 V2 首发，或延后到后续小版本。
- Giveaway 奖品类型、履约责任主体及跨境运输限制。
- Link Safety 威胁情报供应商和告警阈值。
- Link Directory 是否允许付费 Sponsor 位，以及具体披露样式。
- 商家未来是否存在平台外订阅/推广收费；当前 V2 不实现站内收款。
