# HelloPit V2 API 与多维权限契约

> **API 演进原则**：保留全部既有 `/api/v1/*` 契约向后兼容，V2 新增接口作为增量资源挂载于 `/api/v1/*`，不引入不必要的 `/api/v2/*` 分叉。  
> **安全红线**：所有写接口均强制执行 Session 校验、邮箱激活门禁（明确允许的未验证/公开退订路径除外）、邮箱域名白名单校验、CSRF（`Origin/Referer` + `Content-Type`）、Zod 入参校验与行锁/幂等保护。

---

## 1. 全系统多维权限矩阵

V2 严格将以下四个维度分离，任何接口不得用单一 `role` 字段绕过校验：
1. **Account & Email Gate**：`Anonymous` / `Unverified`（降级匿名视图，写操作 `403 EMAIL_NOT_VERIFIED`）/ `Active Member` / `Muted` / `Banned` + **邮箱域名是否在白名单**；
2. **Community Trust Level & Moderation Role**：`TL0–TL7` 与 `member / moderator (含 node_moderators) / admin`；
3. **Merchant Membership & Operating Status**：个人 1:1 绑定或企业 `Owner / Trade Manager / Editor` + 商家是否 `Verified`；
4. **Transaction Scope & Legal Gate**：是否本笔 `Trade Intent` / `Trade Transaction` 有效参与方主体当前授权人 + 是否已接受最新有效法律版本（重大更新未签返回 `409 LEGAL_ACCEPTANCE_REQUIRED`）+ 所在地区是否通过 `Jurisdiction Feature Gate`。

| 操作资源 | Anonymous / Unverified | Member (`TL0–TL2`) | Member (`TL3+`) | Merchant `Owner` | Merchant `Trade Manager` | Merchant `Editor` | Moderator | Admin |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 公开商家主页与目录 | 允许 | 允许 | 允许 | 允许 | 允许 | 允许 | 允许 | 允许 |
| 发布个人 `Trade Topic` | 禁止 | 禁止 | 允许 | 若本人 `TL3+` 可个人发 | 若本人 `TL3+` 可个人发 | 若本人 `TL3+` 可个人发 | 若 `TL3+` | 若 `TL3+` |
| 代表 `Verified Merchant` 发 `Trade Topic` | 禁止 | 允许(须本人为商家授权 `Owner`/`Trade Manager`) | 允许(授权) | 允许 | 允许 | **禁止** | **禁止**(除非本人为商家授权) | **禁止**(除非本人为商家授权) |
| 维护商家公开展示资料 | 禁止 | 禁止 | 禁止 | 允许 | 禁止 | 允许 | 禁止 | 禁止 |
| 提交认证 / 管企业成员 / 转移 Owner | 禁止 | 禁止 | 禁止 | 允许 | **禁止** | **禁止** | 禁止 | 审核与失联恢复管理 |
| 发起 `Trade Intent`（非发帖方） | 禁止 | 允许(`TL0+`) | 允许 | 允许(代表商家) | 允许(代表商家) | **禁止**(不可代表商家) | 按普通人(不可代操他人) | 按普通人(不可代操他人) |
| 接受 / 拒绝 / 撤回 `Trade Intent` | 禁止 | 本人意向可 | 本人意向可 | 商家相关可 | 商家相关可 | **禁止** | **禁止**(永不代达成) | **禁止**(永不代达成) |
| 查看本人/所属商家 `Trade Transaction` 详情 | 禁止 | 仅本人参与交易 | 仅本人参与交易 | 所属商家参与交易 | 所属商家参与交易 | **永久禁止** | 仅看举报摘要(不含未授权私密联系方式) | 仅审计视图(不含未授权私密联系方式) |
| 交易联系方式交换、进度更新、完成声明/确认/取消 | 禁止 | 仅本人参与交易 | 仅本人参与交易 | 所属商家参与交易 | 所属商家参与交易 | **永久禁止** | **永久禁止**(永不代操交易) | **永久禁止**(永不代操交易) |
| 提交交易异常举报 | 禁止 | 仅本人参与交易 | 仅本人参与交易 | 所属商家参与交易 | 所属商家参与交易 | **禁止** | 处理举报 | 处理举报 |
| 提交 `Trade Review`（仅 `Completed`） | 禁止 | 仅本人参与交易 | 仅本人参与交易 | 所属商家参与交易 | 所属商家参与交易 | **禁止** | 违规评价治理 | 违规评价治理 |
| 邮件偏好中心 `/settings/notifications/email` | 禁止 | 允许管理本人 | 允许管理本人 | 允许管理本人 | 允许管理本人 | 允许管理本人 | 允许管理本人 | 允许管理本人 |
| 公开退订页 `/email/unsubscribe?token=...` | **允许**(凭有效 Token 免登单向退订) | 允许 | 允许 | 允许 | 允许 | 允许 | 允许 | 允许 |
| 邮箱域名白名单 / 地区开关 / 商家审核与失联恢复 | 禁止 | 禁止 | 禁止 | 禁止 | 禁止 | 禁止 | 禁止 | **仅 Admin** |

---

## 2. V2 增量 `/api/v1/*` 端点清单

### 2.1 全球化与邮箱白名单（`identity` & `shared`）
- `PATCH /api/v1/auth/preferences`：更新本人语言偏好（`zh-CN` / `en`）、IANA 时区与声明居住地区（需已登录且激活；匿名语言偏好写入独立语言 Cookie）。
- `GET /api/v1/admin/email-allowlist`：Admin 查看中央允许域名列表及审计记录。
- `POST /api/v1/admin/email-allowlist` / `DELETE /api/v1/admin/email-allowlist/[domain]`：Admin 增删允许域名（需理由，写不可篡改审计日志并即时刷新全局版本化缓存；中央白名单为唯一事实源，严禁删除最后一条活跃规则导致自我锁死 `409 ALLOWLIST_CANNOT_BE_EMPTIED`；Admin 亦不得借普通用户接口绕过白名单）。
- **核心前端路由扩展**：语言/时区偏好设置（`/settings`）、邮件通知偏好中心（`/settings/notifications/email`）、免登录公开退订页（`/email/unsubscribe`）、独立受控隐私中心（`/legal/privacy-requests` 及公开受控入口）、商家中心（`/merchants/new`、`/merchants/[slug]`、`/merchants/[slug]/manage`）、交易工作台（`/trade-intents`、`/transactions/[publicId]`）与 Admin 治理台（`/admin/*`）。

### 2.2 邮件偏好与退订（`notification`）
- `GET /api/v1/notifications/email/preferences` & `PUT /api/v1/notifications/email/preferences`：读取/更新本人可选邮件分类开关（严格拦截试图关闭必要安全/服务邮件的请求）。
- `GET /api/v1/notifications/email/unsubscribe?token=...`：**只读校验** Token 元数据与退订类别摘要（**严禁修改任何数据**，防邮件扫描器预取误触发）。
- `POST /api/v1/notifications/email/unsubscribe`：执行分类退订或退订全部可选邮件（同时兼容页面表单 JSON 与 RFC 8058 `application/x-www-form-urlencoded` `List-Unsubscribe=One-Click` 免登一键 POST）。

### 2.3 法律政策、地区准入与隐私请求（`legal`）
> **法务文本边界声明**：本规格文档仅定义版本存储、同意存证、重大修订拦截与隐私请求工作流的工程契约，**不构成已经过执业律师审定的正式法律政策正文**；平台不宣称单一默认配置自动符合全球所有司法辖区法规。

- `GET /api/v1/legal/documents` & `GET /api/v1/legal/documents/[slug]`：读取当前各适用语言（`zh-CN` 默认回退）不可变政策版本。
- `POST /api/v1/legal/acceptances`：提交指定版本政策同意记录（支持注册受限上下文及登录后重大修订重签，校验幂等约束）。
  - **重大修订拒绝（`409 LEGAL_ACCEPTANCE_REQUIRED`）精确边界**：
    - **拦截清单**：未重新确认对应最新 `Major Revision` 版本前，拦截发布/编辑 `Topic`、`Reply`、`Append`、申请商家认证、代表商家管理/发布 `Trade Topic`、发起/接受 `Trade Intent`、推进新完成声明及提交评价；
    - **必须始终放行清单**：允许继续浏览公开页面与历史交易只读查看、查阅最新政策差异、退出登录、进入邮件偏好/退订管理、提交/追踪法定隐私请求（`Privacy Request`）、以及执行安全改密或自主注销账户（不受强签绑架）。
- `GET /api/v1/legal/jurisdictions/check?countryCode=XX`：查询特定 ISO 3166-1 alpha-2 地区当前的商家认证开放策略（公开只读不含内部风控细节）。
- `POST /api/v1/legal/privacy-requests` & `GET /api/v1/legal/privacy-requests`：已登录用户发起并追踪隐私访问/导出/更正/删除/投诉请求（另提供独立受控公开表单路由用于无法登录或原邮箱失去白名单资格用户的受控隐私请求入口；优先在安全认证会话内通过受保护下载交付，无法使用在线通道时转入人工合规交付，严禁向非白名单域自动发信）。
- **注销与存量交易联动契约**：个人用户发起自主注销或隐私删除不被未完结个人交易永久阻断，受理后立即冻结新增业务、吊销会话且绝不篡改存量交易；仅自助注销且仍为有效企业唯一在任 `Owner` 时返 `409 LAST_MERCHANT_OWNER_CANNOT_DELETE` 引导先移交/退市（法定隐私删除请求遇无法自助交接时，冻结个人号并转 `Admin` 受控 `owner-recovery` 衔接，绝不永久阻断法定注销）。
- `GET /api/v1/legal/privacy-requests/[publicId]/export`：经身份重验证后获取短期签名安全导出包下载。
- `GET /api/v1/admin/legal/*`、`GET/POST /api/v1/admin/jurisdictions`、`GET/POST /api/v1/admin/privacy-requests/[publicId]`：Admin 法律版本发布、地区开关配置与隐私请求处理。

### 2.4 商家主体、团队与认证（`merchant`）
- `GET /api/v1/merchants/[slugOrPublicId]` & `GET /api/v1/merchants/[slugOrPublicId]/topics`：读取公开商家主页与名下公开 `Trade Topic`（零泄露私有法人资料与敏感证件）。
- `POST /api/v1/merchants`：发起创建个人或企业商家草稿（校验地区准入、同意 `Merchant Terms`、个人 1:1 上限与企业数量上限）。
- `PATCH /api/v1/merchants/[publicId]`：更新公开资料（`Owner` / `Editor`）。
- `POST /api/v1/merchants/[publicId]/applications/submit` & `POST /api/v1/merchants/[publicId]/evidence`：提交认证申请 / 补件私有材料（仅 `Owner`，私有加密存储）。
- `POST /api/v1/merchants/[publicId]/withdraw`：商家 `Owner` 主动退出注销资质（`Withdrawn`，触发关闭活跃 Topic，保护存量交易）。
- `GET/POST /api/v1/merchants/[publicId]/members`、`PATCH/DELETE /api/v1/merchants/[publicId]/members/[accountPublicId]`：企业成员邀请、接受、变更角色与即时撤权（仅 `Owner`）。
- `POST /api/v1/merchants/[publicId]/ownership-transfer` & `POST .../ownership-transfer/accept`：企业 `Owner` 转移（需双方身份重认证、新 Owner 接受，并在同一事务原子将原 Owner 降级或移出，防旧 Owner 越权）。
- `GET /api/v1/admin/merchant-applications` & `POST /api/v1/admin/merchant-applications/[publicId]/decision` & `POST /api/v1/admin/merchants/[publicId]/status` & `POST /api/v1/admin/merchants/[publicId]/owner-recovery`：Admin 审核通过/退回补件/拒绝/暂停(`Suspended`)/复核，以及最后一名 Owner 永久失联后的受控高敏审计人工恢复。

### 2.5 轻量交易与评价/举报（`marketplace` & `moderation`）
- **扩充 V1 `POST /api/v1/topics`**：支持可选 `partyType: "member" | "merchant"` 与 `merchantPublicId`（校验 `TL3+` 或 `Verified Merchant` 双轨准入、`Trade Disclaimer` 版本同意及商家发帖风控）。
- `POST /api/v1/trade-topics/[topicPublicId]/intents`：非发帖方发起 `Trade Intent`（支持以个人或授权商家身份，检验主体级单一 `Pending` 唯一约束、防自买自卖、冷却期与频控）。
- `GET /api/v1/trade-intents`：查看本人（或授权商家）发出与收到的意向列表。
- `POST /api/v1/trade-intents/[publicId]/accept`（需带 `Idempotency-Key` 及多交易确认标志）、`.../decline`、`.../withdraw`：同一事务内完成接受并原子建单或置入终态。
- `GET /api/v1/transactions` & `GET /api/v1/transactions/[publicId]`：严格校验仅本笔参与主体授权人可见的私有详情（禁止公共缓存）。
- `POST /api/v1/transactions/[publicId]/contacts` & `DELETE /api/v1/transactions/[publicId]/contacts/[disclosurePublicId]`：在 `InProgress` 阶段主动授权披露/撤回单笔交易私密联系方式。
- `POST /api/v1/transactions/[publicId]/progress-updates`：追加自述进度备注（刷新 `last_meaningful_activity_at` 且受频控）。
- `POST /api/v1/transactions/[publicId]/completion-claims`、`.../completion-claims/[claimId]/confirm`、`.../withdraw`、`.../reject`：双方完成声明、另一方确认完成（禁同人双签）、撤回与必填原因退回。
- `POST /api/v1/transactions/[publicId]/cancel`：仅 `InProgress` 下任一方必填原因单方终止记录至 `Cancelled`（`CompletionPending` 明确拒绝）。
- `POST /api/v1/transactions/[publicId]/reviews` & `POST /api/v1/trade-reviews/[reviewPublicId]/reply`：仅 `Completed` 交易窗口期内双向提交双盲评价及被评方 1 次公开回复。
- `POST /api/v1/transactions/[publicId]/reports` & `GET /api/v1/moderation/my-reports`：提交交易异常举报与查看自己举报的基本受理状态/结论（严禁泄露审核内参或他人隐私）。

---

## 3. 核心规范错误码扩展

| HTTP | 错误码 | 触发场景 |
| :--- | :--- | :--- |
| `403` | `EMAIL_DOMAIN_NOT_ALLOWED` | 邮箱域名不在中央白名单中（响应不泄露具体白名单明细） |
| `403` | `JURISDICTION_RESTRICTED` | 目标操作在用户声明国家/地区未获合规开放或受限 |
| `409` | `LEGAL_ACCEPTANCE_REQUIRED` | 注册、商家入驻或交易动作前缺少最新必需法律政策或重大修订同意 |
| `403` | `MERCHANT_NOT_AUTHORIZED` | 非有效授权成员操作商家，或 `Editor` 越权访问交易/意向/联系方式/Trade Topic |
| `409` | `MERCHANT_NOT_VERIFIED` | 商家未处于 `Verified` 经营态（如 `Expired` / `Withdrawn` / `Suspended`）试图发帖或接新意向 |
| `409` | `INTENT_ALREADY_PENDING` | 同一 `Trade Party` 在同一 `Trade Topic` 下已存在待处理意向 |
| `409` | `MULTI_TRANSACTION_CONFIRM_REQUIRED` | 原帖已存在进行中交易，再次接受新意向须用户显式二次确认防重复承诺 |
| `409` | `TRANSACTION_STATE_CONFLICT` | 非法状态转换（例如试图在 `CompletionPending` 直接取消，或重复确认 `Completed`） |
| `403` | `SELF_CONFIRMATION_FORBIDDEN` | 同一 `Actor Member` 或同主体试图完成双向确认或自买自卖 |
| `409` | `MERCHANT_SUSPENDED_READ_ONLY` | 商家处于 `Suspended` 状态，拦截被暂停方发起进度更新、完成声明、确认、退回或撤回等交易推进操作 |
| `409` | `LAST_MERCHANT_OWNER_CANNOT_DELETE` | 自助注销账号仍为某企业唯一在任 `Owner`，须先转移或使商家退市（法定删除请求转 `Admin` 受控冻结接管兜底） |
| `409` | `ALLOWLIST_CANNOT_BE_EMPTIED` | 禁止通过 Admin 后台删空全站最后一条活跃允许域名（或删去最后一名活跃 Admin 绑定域）以免自我锁死 |
| `400` | `INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN` | 邮件退订 Token 格式无效、不存在或已过期（提示前往偏好中心管理，不泄露账户存在性） |

---

## 4. 缓存、搜索与日志安全规则

1. **严格防公共缓存**：所有个人偏好、商家私密认证/证据、`Trade Intent`、`Trade Transaction`、单笔联系方式、`Progress Update`、隐私请求及通知设置接口必须返回 `Cache-Control: private, no-store`。
2. **公开多语种缓存变体**：公开页若启用短期页面缓存，必须显式以协商后的站点语言作为缓存变体维度，绝不允许把 `en` 与 `zh-CN` 互相串缓存或将已登录用户的私人偏好泄露给匿名缓存。
3. **搜索与日志零泄露**：搜索引擎绝不索引 `legal_name`（未主动/依法公开时）、认证材料、交易记录、私密联系方式、未公开 `blind_pending` 评价及内部举报笔记；系统日志严禁打印原始认证材料、Token 明文、个人身份号与私有联系方式正文。
