# 02 — 全需求可追溯与验证矩阵（`v2.0.0-rc.1`）

> **矩阵依据**：V1 基线规格（GitHub Issue `#1`、61 条 User Stories、`V1-T01`–`V1-T22` 对应 Issues `#2`–`#23`）、V2 定案产品规格（`Q1`–`Q17`、[PRD.md](file:///D:/Project/www.hellopit.com/docs/product/v2/PRD.md)、`V2-T01`–`V2-T20` 对应 Issues `#44`–`#63`）、[EMAIL-EVENT-MATRIX.md](file:///D:/Project/www.hellopit.com/docs/product/v2/EMAIL-EVENT-MATRIX.md)（63 场景 / 62 唯一模板），以及 RC 新增切片（`/setup`、白名单管理台、隔离在线更新中心）。

---

## 一、HelloPit V1 需求切片覆盖追溯（`T01`–`T22` / 61 条用户故事全集）

| 任务切片 | GitHub Issue | 覆盖领域与代表性功能边界 | 本地自动化回归验证 | Staging 实机验证状态 |
| :--- | :---: | :--- | :--- | :---: |
| `T01` | `#2` | Modular Monolith 骨架、Docker 双进程、健康探针、PostgreSQL 迁移锁、模块依赖边界 | Vitest + `eslint` DAG + Docker 构建 | **PASS**（6 容器实机稳定运行） |
| `T02` | `#3` | BullMQ Worker、Outbox 事务投递、失败重试/幂等/死信、四大独立 Adapter/Fake | `worker-outbox.integration.test.ts`（含 `DEF-RC-001` 回归） | **PASS**（真实 Redis/Worker 消费零死信） |
| `T03` | `#4` | Argon2id 注册/登录、有状态 Session（PG + Redis）、密码重置、CSRF 防爆破 | `auth-security.test.ts` + HTTP 集成 | **PASS**（`Turnstile` 生产模式 **NOT VERIFIED**） |
| `T04` | `#5` | 强制邮箱验证门禁、未验证账户匿名降级浏览与 `403 EMAIL_NOT_VERIFIED` | HTTP 集成 + Playwright E2E | **PASS** |
| `T05` | `#6` | GitHub OAuth（State/PKCE）、双轨绑定解绑、禁止未验证邮箱自动接管账户 | `oauth-security.test.ts` + HTTP 集成 | **HTTP 集成 PASS**（公网真实 GitHub OAuth App **NOT VERIFIED**） |
| `T06` | `#7` | 换绑邮箱双阶段不失登录态、180 天改名冷却、`308` 历史别名重定向、账号注销匿名化 | HTTP 集成测试 | **PASS**（含 `308` 重定向、重验证注销实测） |
| `T07` | `#8` | Tab/Node 分类、桌面紧凑两栏与 390px 移动端自适应、亮暗主题、快捷键 | Playwright E2E | **PASS**（Chromium/Firefox/WebKit 零横向溢出） |
| `T08` | `#9` | Magic Bytes 图片校验、禁 SVG、`sharp` 重编码去 EXIF、S3 兼容存储与防爆破 | `media-security.test.ts` | **PASS**（RustFS + Caddy `_media` 沙箱实测；生产独立 CDN 域 **NOT VERIFIED**） |
| `T09` | `#10` | Discussion Topic、12 位 Base36 公开 ID、GFM 无原始 HTML 安全渲染、SSR 与 SEO | `markdown-security.test.ts` + HTTP | **PASS**（`robots.txt` / `sitemap.xml` / canonical） |
| `T10` | `#11` | 线性 `max_floor` 原子楼层分配、分页与跨页锚点 `#reply-<floor>`、引楼预览 | PostgreSQL 并发集成测试 | **PASS** |
| `T11` | `#12` | Topic/Reply 10 分钟编辑撤回窗口、不可变软删除占位、最多 10 条 × 2000 字 Append | 集成与 HTTP 测试 | **PASS** |
| `T12` | `#13` | Upvote、不可变追加 Credit Ledger、每日签到、TL0 不产分与防自赞幂等 | `engagement` 集成测试 | **PASS**（配置门禁 `CREDIT_POLICY_NOT_CONFIGURED` 与配置后记账实测） |
| `T13` | `#14` | Bookmark 收藏、Watch 关注与单帖个人 Ignore 忽略筛选（未设全局 Member Block） | HTTP + 集成测试 | **PASS** |
| `T14` | `#15` | TL0–TL7 信任等级自动评估 Worker、Admin 手动覆盖优先级锁定与热门分重算 | `trust-level.unit.test.ts` + 集成 | **PASS** |
| `T15` | `#16` | PostgreSQL 全文检索、隐藏帖与私密联系方式零泄露过滤 | HTTP + 集成测试 | **PASS** |
| `T16`–`T17` | `#17`–`#18` | V1 `Trade Topic` 五态状态机、`TL3+` 社区准入、联系方式权限分级与 30 天过期联动 | `trade-state-machine.unit.test.ts` + HTTP | **PASS** |
| `T18` | `#19` | Outbox 通知持久化、同对象 Upvote 聚合通知、SSE 实时推送与断线重连补齐 | HTTP SSE 测试 | **PASS**（8 路并发 SSE `200 OK`） |
| `T19`–`T21` | `#20`–`#22` | 举报队列、Node 越权隔离、`Sink`/锁定/隐藏 `404`、法定隐私清除、Admin 编排后台 | HTTP + 安全渗透测试 | **PASS** |
| `T22` | `#23` | V1 真实 Next.js HTTP 回归、安全渗透矩阵与 Playwright V1 端到端冒烟 | Playwright V1 5/5 + Vitest 全量 | **PASS** |

---

## 二、HelloPit V2 核心决策（Q1–Q17）与交付切片（`V2-T01`–`V2-T20`）追溯

| 决策 / 切片 | GitHub Issue | 核验核心不变量 | 验证方式与状态 |
| :--- | :---: | :--- | :--- |
| `Q1 / Q13–Q14` (`V2-T01`–`T02`) | `#44`–`#45` | 11+1 模块 ESLint DAG、两阶段无死锁迁移器（`0000`–`0034` + Stage B）、`zh-CN` 默认且唯一缺失回退、`en` 切换与 UTC/时区/币种（排除未批准的抽奖/友链/跳转页/私信/Member Block） | `pnpm i18n:check` + `pnpm lint` + V1->V2 升级演练 + UI 双语实测 (**PASS**) |
| 全局邮箱规范 (`V2-T03`) | `#46` | 中央邮箱域名白名单 `EMPTY_ALLOWLIST -> DENY`（不限制 `MAIL_FROM`）、空白名单拒收 `403`、移除域后即时失效 | `v2-email-allowlist.unit.test.ts` + Staging 注册/增删全链路 (**PASS**) |
| `Q15–Q16` (`V2-T04`–`T06`) | `#47`–`#49` | 8 份不可变法律文档（非执业律师正式文本，标注门禁）、Major Revision 触发 `409 LEGAL_ACCEPTANCE_REQUIRED`、ISO 3166-1 四维 `Jurisdiction Feature Gate`、两路隐私导出/删除及注销不篡改存量交易闭环 | HTTP + Staging 8 份建版/大版拦截/`JP`/`US`/`AQ` 开关/重验证注销 (**PASS**) |
| 邮件治理专项 (`V2-T07`–`T08`) | `#50`–`#51` | 63 业务场景 / 62 唯一集中模板、路径 A（Token 禁落 `outbox_events`）与路径 B 双引擎、`multipart/alternative`、RFC 8058 一键退订（GET 只读防扫描、POST 免登退订）与 Worker Pre-Send 三重拦截 | `v2-email-templates.unit.test.ts` + Staging Mailpit 真实 SMTP 报文与一键退订 (**PASS**；外部 ISP 送达率 **NOT VERIFIED**) |
| `Q2 / Q8 / Q12` (`V2-T09`–`T11`) | `#52`–`#54` | Trust Level × Verification × Reputation 三维正交；个人商家 HMAC 多版本 1:1 自然人去重；企业 `Owner`/`Trade Manager`/`Editor` 隔离；私有加密 S3 敏件桶；`Verified Merchant` 免 TL3 发帖与新商家限流 | HTTP + Staging 企业/个人双轨、`FormData` 敏件入私桶与 `Editor` 隔离实测 (**PASS**；外部第三方 KYC 厂商 **NOT VERIFIED**) |
| `Q3–Q7 / Q9` (`V2-T12`–`T14`) | `#55`–`#57` | `sell`/`service`/`buy` 覆盖（排除 `deal`）；`Trade Party` × `Actor Member` × `Trade Role` 分离；1:N 关联与主体级单 `Pending` 防重；五态 `Trade Transaction`、`CompletionPending` 不可直消及禁止同人双签；单笔授权联系方式终态隐藏 | 10 并发建单竞态 (`201×1 + 409×9`) + Staging `tx1`/`tx2` 全流转实测 (**PASS**) |
| `Q10–Q11` (`V2-T15`–`T16`) | `#58`–`#59` | 五态交易异常举报（复用 `moderation`，无仲裁、不重开 `Completed`、不泄审注）；`Completed` 后双盲评价、防重刷权重与 1 次公开回复 | Staging 举报不改状态 + 双盲评价公开发布 (**PASS**) |
| 治理与总验收 (`V2-T17`–`T20`) | `#60`–`#63` | Admin 治理台、跨模块安全渗透矩阵、Playwright V1+V2 E2E、V1->V2 升级/恢复演练与配置门禁交付 | Vitest + Playwright + 实机演练 (**PASS**) |

---

## 三、RC 新增关键能力追溯（`/setup`、白名单台、隔离更新中心）

| RC 能力切片 | 覆盖核心要求 | 实测验证结果 |
| :--- | :--- | :--- |
| **受控冷启动引导 (`/setup`)** | `node dist/init-setup-token.cjs` 签发高熵哈希凭证；消费创建首位 `Admin` 后不可重放（`409`）；保留用户名登入 `/admin` 后配置首个邮箱域 | `rc-setup-and-updates.http.test.ts` + Staging Step 1 全过程 (**PASS**) |
| **Admin 白名单检索与批量管理** | `/admin#admin-email-allowlist` 强制 `requireVerifiedAdminReauthenticated`、检索过滤、批量添加与防删空 `409` 守卫 | Staging Step 1 + Step 2 增删拦截 + 截图 `07` (**PASS**) |
| **隔离在线更新中心 (`/admin/updates` + `src/updater/`)** | Web 进程无 Docker CLI / 无 socket；Ed25519 验签 + `sequence` 防重放 + SemVer 防降级 + SSRF 拦截 + 预备份 `pg_dump` + SHA-256 核验 + 故障镜像 503 自动回滚 + 恢复 `2.0.0-rc.1` | `rc-update-manifest.unit.test.ts` + `rc-update-driver.unit.test.ts` + Staging Step 3B 全链路 (**PASS**) |
