# ADR-0015：HelloPit V2 模块边界扩展、既有模块增补与 `/api/v1` 向后兼容

- Status: Accepted (V2 Baseline)
- Date: 2026-12-14
- Context: V1 确立了 8 大垂直业务模块、ESLint 静态依赖守卫与 `/api/v1/*` REST 契约（ADR-0006）。V2 围绕全球化、商家、轻量交易与合规扩展后，需要避免把新需求散乱塞进 V1 既有模块导致上帝模块（如将双边交易混入 `discussion`），也要防止未经讨论地过度拆分成十几个碎模块或无故破坏既有 `/api/v1` 客户端契约。

## Decision

- **11 模块垂直划分（保留 V1 8 模块 + 新增 3 个高内聚 V2 模块）**：
  - 保留 V1 8 模块所有权不变：`identity`、`taxonomy`、`discussion`、`engagement`、`notification`、`moderation`、`media`、`search`。
  - 新增 3 个独立垂直模块：
    1. **`merchant`**：`Merchant`（Individual / Business）、`MerchantMembership`（Owner / Trade Manager / Editor）、`MerchantApplication`、`MerchantVerificationCase`、`MerchantEvidence`、`MerchantStatusHistory` 与商家公开主页；
    2. **`marketplace`**：`Trade Intent`、`Trade Transaction`、`Progress Update`、单笔交易受控联系方式披露、`Trade Review` 与 `Merchant Reputation`；
    3. **`legal`**：不可变法律政策版本库、分级同意记录、重大修订重签检查、`Privacy Request`、异步数据导出、`RetentionRule` 与 `Jurisdiction Feature Gate`。
- **既有模块增量扩展定位（不新建多余模块）**：
  - **`notification`**：承接 V2 集中式多语种邮件模板引擎、邮件事件路由、`Email Preference Center`、公开退订页及 RFC 8058 一键退订；明确**不新建 `messaging` 模块**。
  - **`identity`**：扩展用户偏好（`locale`、`time_zone`、`residence_country_code`）与全站统一的中央邮箱域名白名单配置及实时校验服务（单一事实源，不在 `accounts` 持久化冗余域名状态列）；通过 `shared` 极简 `EmailDispatchPort` 调用集中式认证邮件渲染网关，绝不反向依赖 `notification` 内部实现。
  - **`discussion`**：增量增加可选归属商家标记，以支持认证商家以 `Verified Merchant` 身份发布 `Trade Topic`；`trade_details` 保持 V1 五态兼容。
  - **`moderation`**：在既有举报/审计体系中扩展 `trade_transaction` 目标类型支持异常举报与处理状态对外视图，不建交易仲裁或私有证据附件库。
  - **`shared`**：扩展无路由前缀 i18n 词典、UTC/IANA 时区、ISO 4217 货币格式化及 `SmtpMailAdapter` MIME `multipart/alternative` 能力。
- **边界守卫、DAG 分层与 API 兼容性**：
  - `eslint.config.mjs` 的跨模块静态边界规则完整扩展至全部 11 个模块；禁止跨模块直接访问内部 Schema 或跨表写入，仅允许通过公开 Service 与 Outbox 领域事件协作。
  - 严格确立有向无环同步依赖分层（DAG：`shared` 基座 → `identity` / `taxonomy` / `legal` → `merchant` / `media` / `moderation` / `discussion` / `engagement` / `notification` / `search` → `marketplace`；`identity` 认证直发邮件通过 `shared` 端口接口与组合根注入 `notification` 实现破环，`discussion` 与 `merchant`、`marketplace` 间逆向联动全部走 Outbox 领域事件）。
  - V1 既有 `/api/v1/*` 接口保持向后兼容，V2 新增接口统一以增量资源方式挂载在 `/api/v1/*` 下，不创建重复 `/api/v2/*` 路由。
  - 明确**不纳入 V2 范围**的功能（Giveaway 抽奖、友情链接/赞助目录、品牌外链跳转中间页、Member Block、签到升级、站内通用/交易聊天、入站邮件处理）不得提前建表或占用模块边界。

## Considered Options

- **将 `Trade Intent` 与 `Trade Transaction` 并入 `discussion`**：公开帖子模型与双边私有交易/联系方式授权高度耦合，极易引发私有数据泄露至公开 SSR/Search。
- **照搬旧 PR `#43` 草案一次性新增 `messaging`、`campaign`、`linksafety`、`directory` 等多个上下文**：严重偏离已收敛的 V2 四大核心主干。

## Consequences

- 后续工程拆单仅围绕这 11 个模块与既有 `shared`/Worker 底座组织；任何 V1 数据库变更（如 `accounts` 新列、`topics.merchant_id`、`reports.target_type` 长度扩宽、`notification` 新表）全部采用非破坏性增量迁移，保障既有 V1 测试与生产数据平滑升级。
