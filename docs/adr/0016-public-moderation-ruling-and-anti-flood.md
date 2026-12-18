# ADR-0016: 公开处罚公示页（/ruling）与可配置词级防灌水（Anti Flood）

- **状态**: Accepted
- **日期**: 2026-12-19
- **相关规范**: `GLOSSARY.md`、ADR-0005（软删除占位保留楼层编号）、ADR-0006（模块化单体边界）、ADR-0012（受控联系方式披露）

## 1. 背景

HelloPit 已有仅追加、不可篡改的 `moderation_logs` 审计表与统一管理后台（V2-T17），但在面向普通用户的治理透明度与信息密度保障方面存在两项明显缺口：

1. **治理动作缺乏公开透明窗口**：匿名访客与普通成员无法查阅全站公开处罚记录，容易在发生禁言、沉底、隐藏或封禁后产生「治理黑箱」质疑。
2. **低信息量水贴缺少即时拦截机制**：如“哦”“呵呵”“沙发”“前排”“顶”“已阅”“路过”“666”等无信息量回复在未受约束时会稀释讨论区信息密度，与 `GLOSSARY.md`「融合高信息密度讨论秩序与现代高频互动体验」的定位冲突。

同时，社区对 AI 生成内容的透明度亦需要明确约束，应在帮助中心与《可接受使用政策》中明文告知。

## 2. 决策

### 2.1 公开处罚公示页（`/ruling` 与 `GET /api/v1/moderation/ruling`）

- **同源只读查询**：公示数据直接来源于 `moderation_logs` 表，通过 `src/modules/moderation/ruling-service.ts` 对外提供只读分页与筛选查询，严禁另建可随意篡改的副本表。
- **公开动作白名单**：仅展示面向社区治理且适合公开的动作类型（`sink_topic`、`hide_topic`、`hide_reply`、`lock_topic`、`set_disputed`、`clear_disputed`、`mute_account`、`ban_account`、`unban_account`、`set_trust_level_override`、`clear_trust_level_override`、`merchant_suspended`），不泄露后台内部配置变更、品牌上传或隐私导出等运维日志。
- **严格隐私脱敏**：
  - 不暴露 `actorAccountId`、管理员/版主用户名、`beforeState`、`afterState` 等内部字段；执行者仅以角色中文名展示（如“管理员”“版主”）。
  - 处罚理由经 `sanitizePublicRulingReason()` 脱敏：自动屏蔽邮箱地址、手机号、疑似微信号/TG/QQ 联系方式片段，并截断至 240 字符以内，符合 ADR-0012 的联系方式披露边界。
- **申诉与只追加说明**：每条公示均附带站内举报/申诉入口（`/moderation/my-reports`）与隐私权利请求入口（`/legal/privacy-requests`），并在页首明确公示只追加、不事后静默篡改原则。
- **访问权限**：`/ruling` 页面与 `GET /api/v1/moderation/ruling` 接口对匿名访客公开可读，使用 `DocsShell` 独立阅读布局。

### 2.2 可配置词级防灌水（Anti Flood）

- **全局配置键**：在 `system_configs` 中新增配置键 `anti_flood.policy`（定义于 `src/shared/config/anti-flood.ts`），包含：
  - `enabled`（默认 `true`）：全局开关；
  - `triggerWords`（默认 `["哦","呵呵","沙发","前排","顶","已阅","路过","666"]`）：可配置触发词表；
  - `baseCooldownSeconds`（默认 `3600`）：首次触发冷却秒数；
  - `escalationMultiplier`（默认 `2`）：24 小时内重复触发递增倍数；
  - `maxCooldownSeconds`（默认 `86400`）：冷却上限秒数；
  - `exemptNodeSlugs`（默认 `[]`）：豁免版块 slug 白名单（如沙盒测试区）；
  - `exemptMinTrustLevel`（默认 `null`）：豁免最低信任等级（`null` 表示不按等级豁免）。
- **归一化匹配策略**：对回复正文去除首尾空白、标点符号与常见零宽/空白字符后，若**整条回复归一化后完全命中**触发词表中的任一词，则视为灌水拦截（避免误伤包含“沙发客”“置顶教程”等正常讨论句子）。
- **Redis 冷却与递增**：
  - 冷却键：`discussion:anti_flood:cooldown:${accountId}`；
  - 24 小时累犯计数键：`discussion:anti_flood:strikes:${accountId}`（`TTL = 86400s`）；
  - 冷却检查与版块查询**必须在打开 PostgreSQL `FOR UPDATE` 事务锁之前执行**，避免无意义的数据库锁竞争；
  - 若 Redis 临时不可用，按既定高可用原则降级放行并记录警告，不阻断正常社区发回复。
- **明确用户反馈**：触发或处于冷却中均返回 `429`（`ANTI_FLOOD_TRIGGERED` / `ANTI_FLOOD_COOLDOWN`），响应消息中明确说明命中的触发词及剩余冷却时长。
- **后台管理与审计**：`anti_flood.policy` 纳入 `AllowedAdminConfigKey`，仅管理员在重验证后通过 `/api/v1/admin/configs` 更新并写入 `moderation_logs`。

### 2.3 规则明文化与 AI 内容标注

- `/help` 页面明文列示当前默认防灌水触发词、冷却递增规则及 AI 生成内容标注要求，并链接至 `/ruling`。
- 《可接受使用政策》（`src/modules/legal/default-policies.ts`）补充 AI 生成内容须显式标注的草案条款。

## 3. 后果与影响

- **正面**：社区治理公开可查、可监督；低质水贴被即时拦截且可按版块/信任等级精细豁免；全部配置与审计遵循既有 `system_configs` + `moderation_logs` 模式，零新数据表迁移。
- **限制**：首版 `anti_flood` 仅针对 `createReply` 生效且依赖整句归一化匹配；如需更细粒度的语义反垃圾或申诉结果自动回填字段，将在后续独立 ADR 中演进。
