# HelloPit V2 Release Candidate（`v2.0.0-rc.1`）全量源码与供应链审计初报

> **基线分支**：`rc/v2.0.0-rc.1`（基于 `main` @ `e7e5977c61277bae42eccbc6d52ef6cf86e001dd`）
> **审计范围**：11 个业务模块、`src/shared/*`、`src/app/**`（124 个 API Route Handlers 及全站页面组件）、`src/worker/*`、34 份 PostgreSQL 迁移文件、`Dockerfile`、`docker-compose.yml`、`scripts/*`、`package.json` 与 `pnpm-lock.yaml`。
> **当前状态**：初轮扫描已完成（部分结构性缺失与发现将在 RC 切片与 Phase 4 修复后复测归档）。

---

## 一、供应链与容器镜像安全扫描（`pnpm audit --json`）

| 模块 | 严重等级 | 公告 / 漏洞简述 | 运行态影响评估 | 处置结论 |
| :--- | :---: | :--- | :--- | :--- |
| `tinypool` (`vitest` 传递依赖) | **CRITICAL** (`1241260`, `1241261`) | Worker options 原型污染导致 RCE | 仅 `devDependencies`（Vitest 测试运行器），不打包进 Dockerfile `runner` 生产镜像 | **DEV_ONLY**（Phase 4 评估隔离；不入生产包） |
| `vitest` / `@vitest/mocker` | MODERATE (`1193683`, `1193684`, `1242767`) | Dev server Mock 注册路径穿越 / 代码注入 | 仅 `devDependencies`，不进入 `.next/standalone` 生产镜像 | **DEV_ONLY** |
| `esbuild` (`drizzle-kit` 传递依赖) | MODERATE (`1102341`) | Dev server CORS 设置过宽 | `drizzle-kit` 仅离线生成迁移，不进入运行镜像 | **DEV_ONLY** |
| `drizzle-orm < 0.45.2` | **HIGH** (`1116251`) | 动态 SQL Identifier 转义缺陷 | 生产运行依赖；已检查全仓库仅使用 Drizzle 类型化列与固定 `sql.raw("'${this.tsConfig}'::regconfig")`（经严格正则 `/^[a-z0-9_]+$/i` 校验） | Phase 4 核查并评估安全升级至 `>=0.45.2` 或验证固定接口无暴露面 |
| `zod < 4.6.6` | **HIGH** (`1243066`) | 超大无上限数组校验导致内存耗尽 DoS | 生产运行依赖；`zod@3.25.76` 分支需核查所有 `z.array(...)` 是否均已施加 `.max(...)` 上限 | Phase 4 全面核查全部 `z.array(` 定义并补齐长度上限防 DoS |

---

## 二、源码全量静态安全与功能完整性发现（按 P0–P3 分类）

| 编号 | 级别 | 位置 | 问题描述与影响 | 计划处置 |
| :--- | :---: | :--- | :--- | :--- |
| `AUD-P0-01` | **P0** | 系统初始化与白名单前置约束（原 `V2-T03`） | 首次安装必须依赖运维提前跑 `bootstrap-allowlist` 才允许任何管理员登录，未实现安装后首位 Super Admin 受控初始化及管理员本地登录进后台配置白名单；同时缺少后台在线更新中心（Pull 检测、Ed25519 验签、隔离更新执行器、备份与失败回滚）。 | **RC 新增切片 1 & 切片 2 实现并全量验收** |
| `AUD-P1-01` | **P1** | `src/shared/env.ts` (`L84-96`) | `MERCHANT_IDENTITY_HMAC_KEY_V1` 与 `MERCHANT_EVIDENCE_ENCRYPTION_KEY` 默认回退到源码内明文测试字符串 `hellopit-dev-...`，生产未配置时静默使用公开密钥存在严重安全隐患。 | Phase 4 增加生产模式强校验门禁（非测试显式豁免禁止默认开发密钥） |
| `AUD-P1-02` | **P1** | `src/app/api/v1/admin/email-allowlist/route.ts` | `POST` 添加邮箱域名白名单当前仅调用 `requireVerifiedAdmin` 而未强制 `requireVerifiedAdminReauthenticated`，且缺乏搜索过滤与批量导入能力。 | RC 切片 1 立即升级为 `requireVerifiedAdminReauthenticated` 并补全批量/搜索/审计 |
| `AUD-P1-03` | **P1** | 全量 `z.array(...)` 校验 | 受 `zod` `GHSA-mrhx-c7xc-m3w5` 影响，若 API 请求体存在未限制 `.max()` 的 `z.array()`，恶意超大 JSON 数组可能触发内存膨胀。 | Phase 4 扫描并修复全部无上限 `z.array()` |
| `AUD-P2-01` | **P2** | `src/shared/copy/zh-CN.ts` (`L20, L23`) / `src/shared/i18n/messages/*` | 仍保留 V1 早期占位文案：「每日签到将在互动模块上线后启用」与「Topic 讨论流将在核心讨论切片上线后展示」，与实际已上线功能不符。 | Phase 4 替换为正式产品文案并接入真实右侧热议榜单/登录引导 |
| `AUD-P2-02` | **P2** | `src/app/api/v1/notifications/email/unsubscribe/route.ts` | 唯一未调用 `enforceCsrf` 的写接口：经人工复核，系合规要求——RFC 8058 One-Click `POST` 由第三方邮件客户端直接发起无同源 Origin 头，靠高熵一次性 HMAC/SHA-256 Token 鉴权且 GET 严格只读。 | **BY DESIGN（保留并加注释说明）** |
| `AUD-P3-01` | **P3** | 22 个 `src/app/api/**/route.ts` 文件 | 部分 API 路由缺少显式 `export const dynamic = "force-dynamic"` 声明（虽大多数为 POST/含 cookies，仍建议显式声明防止 Next 构建期缓存误判）。 | Phase 4 统一补齐 `export const dynamic = "force-dynamic"` |

---

## 三、正相检查通过项（全仓复核确认）

- **124/124 API Routes**：全部返回 `jsonNoStore` / `Cache-Control: private, no-store`，无敏感状态泄漏至公共 CDN。
- **HTML 注入防护**：全站仅 `themeInit` 内联脚本及经过 `sanitize-html`（严禁原始 HTML + 协议白名单）渲染的 `bodyHtml` 使用 `dangerouslySetInnerHTML`，其余无直接 XSS 注入点。
- **UI 占位扫描**：全站页面与组件无空白占位事件 `onClick={() => {}}` 或「敬请期待 / 待开发」未完成按钮。
