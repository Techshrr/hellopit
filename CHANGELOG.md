# Changelog — HelloPit

本变更记录遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 约定与 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

---

## [2.0.0-rc.1] — 2026-12-16（Release Candidate / 待配置门禁发布）

### 新增功能（Added）
- **V1 社区与轻量化交易讨论基线（V1-T01–T22）**：
  - 全栈 TypeScript Modular Monolith（Next.js App Router 16.5 + React 19 + PostgreSQL 17 + Drizzle ORM + Redis 7 + BullMQ Worker + Outbox）；
  - 账户与认证体系：Argon2id 密码、强制邮箱验证、有状态 Session（PostgreSQL + Redis）、密码重置、邮箱换绑（重验证闭环）、用户名修改及 180 天冷却与历史别名 `308` 重定向、账号注销匿名化；
  - 线性讨论体系：Tab / Node 层级导航、Topic / 不可变楼层 Reply / Append、限时编辑与软删除占位、GFM Markdown（禁止原始 HTML 与危险协议）、PNG/JPEG/WebP 经 `sharp` 重编码去 EXIF 传 S3、Upvote / Bookmark / Ignore / Checkin / Ledger、TL0–TL7 信任等级、PostgreSQL 全文搜索、SSE 实时通知与节点级 Moderation 审计；
  - 支持 `sell` / `service` / `buy` / `deal` 结构的 V1 Trade Topic 与 TL3+ 社区发布基线。
- **V2 全球化社区与受控轻量化交易系统（V2-T01–T20）**：
  - 全球化多语言基础框架（`zh-CN` 默认且缺失回退、`en` 可选切换、多时区与多币种/地域合规网关）；
  - 中央邮箱域名白名单引擎（`EMPTY_ALLOWLIST -> DENY`，默认拒绝 + 审计追溯 + Worker 发送前实时复查）；
  - 完整 8 项法定合规文档与不可变版本发布（Major Revision 触发 `409 LEGAL_ACCEPTANCE_REQUIRED` 重签门禁）、ISO 3166-1 Jurisdiction Feature Gate，以及已鉴权/公开匿名两路隐私请求（数据导出 / 删除）与防泄密清理；
  - 统一 63 场景 / 62 集中模板邮件目录，支持 `multipart/alternative`、RFC 8058 一键免登退订头（GET 严格只读防预抓取、POST 幂等退订）；
  - 个人商家（严格自然人去重 1:1 HMAC 多版本键控）与企业商家（Owner / Trade Manager / Editor 三层 RBAC、加密私有敏件隔离 S3 桶、所有权转移与管理员受控恢复）体系，并与 Trust Level、Merchant Reputation 三维正交；
  - 独立 `Trade Intent` -> 事务级原子创建 `Trade Transaction`（`InProgress` / `CompletionPending` / `Completed` / `Cancelled` / `Expired` 五态状态机）、按单笔授权披露并终态自动隐藏的受控联系方式交换、不可覆盖追加式进度备注、双盲双向交易评价及交易异常治理举报。
- **RC 系统安装、品牌自定义与独立实时产品体验升级**：
  - `/setup` 首位 Super Admin 一次性高熵初始化向导（`pnpm db:init-setup-token` 签发，消费后立即失效并锁定），以及普通会员 `/login` 与管理员 `/admin/login` 分离入口；
  - Design System 2.0 与独立产品语言体系（`分类 → 版块 → 帖子 → 回复`）、全站界面统一简体中文、单勾选框覆盖全量 4 项注册协议（《服务条款》《可接受使用政策》《隐私政策》《Cookie 政策》）、`POST /api/v1/auth/register` 无条件服务端强制校验，以及首次 GitHub OAuth 注册 `/oauth/consent` + `POST /api/v1/auth/github/complete-signup` 协议确认闭环；
  - 持久化网站基础信息/SEO 设置与 5 类品牌资产在线上传替换（即时同步全站页面与系统邮件，免重新构建部署）；
  - 清晰九分组后台导航架构，新增「置顶帖子聚合管理」与 `PinnedTopicCarousel` 多置顶聚合单行垂直轮播（首页全站置顶 / 版块聚合全站+版块并严格去重，移动端支持显式暂停/继续、手动切换与水平触摸滑动，Worker 周期清理过期置顶）；
  - 全站无刷新实时更新体系（`@shared/realtime` Redis Pub/Sub + ZSET 环形回放、公开 `/api/v1/stream/community` 与私有 `/api/v1/notifications/stream`、前端共享连接池 `useRealtimeStream`、多端局部静默刷新与草稿保留、会话吊销 `session.revoked` 即时中断）；
  - Admin 后台邮箱域名白名单检索、过滤与批量增删域名控制台（强制密码重验证）；
  - 独立的 `/admin/updates` 在线更新与维护中心（Pull 模式零业务数据上报、Ed25519 清单验签、SemVer 防降级与 `sequence` 防重放、Expand-Contract 强制校验、Disk/PG/Redis 预检），及 Web 完全隔离的宿主机/特权守护进程 `hellopit-updater`（`dist/updater.cjs`，预备份 `pg_dump`、SHA-256 核验、原子升级、中断自愈与失败自动回滚）。
- **完整中文工程、产品与运维文档**：
  - 根目录 `README.md`、`.env.example`、`GLOSSARY.md`、`AGENTS.md`；`docs/design-system/`、`docs/design/REALTIME-ARCHITECTURE-AND-OPS.md`、`docs/guides/`、`docs/dev/API-MIGRATIONS-AND-DEV-GUIDE.md` 以及 `docs/ops/` 全套部署、安全、白名单、在线更新与生命周期手册。

### 缺陷修复（Fixed）
- **`DEF-RC-001`**：修复 `src/shared/queue/index.ts` 未转义含 `:` 业务幂等键导致 BullMQ 抛出 `Custom Id cannot contain :`、致使 Outbox 回复/点赞/交易等后台通知进入 `dead_letter` 的问题，新增双射无碰撞 `sanitizeQueueJobId` 并补充真实 Redis/BullMQ 回归测试。
- **`DEF-RC-002`**：修复 `src/app/api/v1/merchants/[publicId]/evidence/route.ts` 默认强制要求 `application/json` 导致浏览器 `multipart/form-data` 商家认证材料上传返回 `415 INVALID_CONTENT_TYPE` 的问题，改为保留同源 CSRF 校验且显式放行 `multipart/form-data` 与 `application/json`（拒绝 `text/plain` 等简单表单类型）。
- **`DEF-RC-003`**：收紧 `src/modules/updater/service.ts` `isAllowedManifestUrl` 校验规则，禁止通过 Web Admin `/api/v1/admin/updates/settings` 接口写入 `http://127.0.0.1`、`localhost`、私网 IP 及云元数据 SSRF 地址（仅由受控环境变量 `UPDATE_MANIFEST_URL` 在显式测试/镜像环境配置环回地址）。
- **`DEF-RC-004`**：补充 `src/app/icon.svg` 消除浏览器请求缺失 `/favicon.ico` 的控制台 404 报错；更新 `src/components/admin/AdminUpdatesClient.tsx` 清单输入提示文案以匹配 HTTPS 安全策略。
- **`DEF-RC-005`**：修复 `src/updater/driver.ts` 中 `runCompose` 直接继承守护进程启动环境 `process.env.HELLOPIT_APP_VERSION` 导致覆盖 `--env-file` 镜像插值、且 `verifyHealthAndCoreEndpoints` 未比对目标版本号的问题，新增 `buildComposeEnvForVersion` 并强制校验健康端点返回的 `version === targetVersion`。

### 安全与配置门禁（Security & Configuration Gates）
- **发布结论**：`READY / GO WITH CONFIGURATION GATES`（工程与核心自托管集成全面验证通过；生产上线前仍须由部署方完成首发国家/地区开放清单、执业法务条款定稿、TL/Credit 参数策略、生产 Turnstile/GitHub OAuth/第三方公网邮件与对象存储凭据配置）。
