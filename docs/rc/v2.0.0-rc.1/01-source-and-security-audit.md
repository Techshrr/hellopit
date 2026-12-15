# 01 — 全量源码、供应链与安全渗透验收报告（`v2.0.0-rc.1`）

> **基线分支**：`rc/v2.0.0-rc.1`（基于 `main` @ `e7e5977c61277bae42eccbc6d52ef6cf86e001dd`）  
> **审计范围**：12 个业务模块（V1/V2 11 模块 + RC `updater` 模块）、`src/shared/*`、`src/app/**`（全站 API Route Handlers 与页面组件）、`src/worker/*`、`src/updater/*`、35 份 PostgreSQL 迁移文件、`Dockerfile`、`docker-compose*.yml`、`scripts/*`、`package.json` 与 `pnpm-lock.yaml`。  
> **当前状态**：静态全量审计 + 阶段 4 源码治理修复 + Staging 公网安全渗透与 5 项实机缺陷修复已全部闭环复验通过。

---

## 一、供应链与容器镜像安全审计（`pnpm audit --json` 复测）

| 模块 | 公告数量与最高严重等级 | 运行态影响评估 | 处置结论 |
| :--- | :---: | :--- | :--- |
| `tinypool` (`vitest` 传递依赖) | **CRITICAL** (`1241260`, `1241261`) | 仅 `devDependencies`（Vitest 测试运行器），不打包进 `Dockerfile` `runner` 生产镜像 | **DEV_ONLY（生产零暴露）** |
| `vitest` / `@vitest/mocker` | MODERATE (`1193683`, `1193684`, `1242767`) | 仅 `devDependencies`，不进入 `.next/standalone` 生产镜像 | **DEV_ONLY（生产零暴露）** |
| `esbuild` (`drizzle-kit` 传递依赖) | MODERATE (`1102341`) | `drizzle-kit` 仅离线开发生成迁移，不进入运行镜像 | **DEV_ONLY（生产零暴露）** |
| `drizzle-orm < 0.45.2` | **HIGH** (`1116251`) | 生产运行依赖；经全仓审计，无用户可控字符串传入动态 SQL Identifier，唯一动态 `tsConfig` 片段受严格正则 `/^[a-z0-9_]+$/i` 约束 | **MITIGATED（无注入暴露面；列入后续小版本例行升级计划）** |
| `zod < 4.6.6` | **HIGH** (`1243066`) | 生产运行依赖；Phase 4 已全仓排查所有 `z.array(...)` 定义并对未封顶路由补齐 `.max(...)` 长度上限，消除超大数组内存膨胀 DoS | **MITIGATED（已补齐全部 `.max()` 上限）** |

**容器与网络隔离核查（`144.202.89.35` Staging 实机）**：
- `Dockerfile` 采用非特权 `nextjs`（UID `1001`）用户运行 `node server.js`，镜像内不含源码开发工具、不含 `.env`、不含 Ed25519 私钥；
- `web` 与 `worker` 容器不挂载 `/var/run/docker.sock`，仅宿主机独立守护进程 `hellopit-updater.service` 持有升级执行权；
- 公网 UFW 仅开放 `22/tcp`、`80/tcp`、`443/tcp`；`Test-NetConnection 144.202.89.35` 实测 `5432` 与 `6379` 均不可从公网连通；`postgres`、`redis`、`mailpit`、`rustfs` 与 `web:3000` 均只绑定 `127.0.0.1`。

---

## 二、全量源码静态发现与 RC 实机缺陷闭环总表（P0–P3）

| 编号 | 级别 | 类别 | 问题描述与影响 | 最终处置与验证结论 |
| :--- | :---: | :---: | :--- | :--- |
| `AUD-P0-01` | **P0** | 静态发现 | 安装后首位 Super Admin 受控引导与隔离在线更新中心缺失 | 已完整实现 `/setup`、Batch 白名单管理、`src/modules/updater` 与 `src/updater/` 并实机验收通过（**CLOSED**） |
| `DEF-RC-005` | **P0** | 实机演练 | `updater` 子进程继承启动期 `HELLOPIT_APP_VERSION` 覆盖 `--env-file` 镜像插值，且健康检查未比对版本号 | 已在 `src/updater/driver.ts` 修复 `buildComposeEnvForVersion` 与版本核验，补充单测 4/4 并通过 Staging 503 自动回滚复验（**CLOSED**） |
| `AUD-P1-01` | **P1** | 静态发现 | 身份 HMAC 与证据加密密钥若使用开发默认串需运行期可感知告警 | `/api/health` 输出 `secretsHardened` 与 `checks.secrets`（Staging 实测 `hardened: true`）（**CLOSED**） |
| `AUD-P1-02` | **P1** | 静态发现 | 邮箱白名单新增路由缺少强制密码重验证守卫 | 已升级 `requireVerifiedAdminReauthenticated`，实机未重验证严格拒收（**CLOSED**） |
| `AUD-P1-03` | **P1** | 静态发现 | `z.array()` 缺少显式上限存在 Zod DoS 风险 | 已全面扫描并补齐 `.max()`（**CLOSED**） |
| `DEF-RC-001` | **P1** | 实机验收 | BullMQ v5 拒收含 `:` 非三段式 `jobId` 致 Outbox 通知进死信 | 已在 `src/shared/queue/index.ts` 增加双射转义 `sanitizeQueueJobId` 并通过 7/7 集成测试与实机 SMTP 验证（**CLOSED**） |
| `DEF-RC-002` | **P1** | 实机验收 | 商家材料 `multipart/form-data` 上传被默认 JSON CSRF 守卫返回 `415` | 已放行 `multipart/form-data` 且保留同源校验（`text/plain` 仍返 `415`），HTTP 回归与实机均 201 通过（**CLOSED**） |
| `DEF-RC-003` | **P1** | 渗透测试 | Admin 更新设置接口允许写入 `127.0.0.1` / `localhost` 构成 SSRF 隐患 | 已封堵所有私网/环回/云元数据主机（Web 接口仅允公网 HTTPS），5 组 SSRF HTTP 用例与实机均返回 `400`（**CLOSED**） |
| `AUD-P2-01` | **P2** | 静态发现 | `zh-CN` 文案残留 V1 早期占位提示词 | 已替换为正式产品文案（**CLOSED**） |
| `AUD-P2-02` | **P2** | 静态发现 | `email/unsubscribe` `POST` 免 CSRF 风险审核 | 确认系 RFC 8058 合规必需设计（高熵 Token + GET 只读）（**BY DESIGN**） |
| `AUD-P3-01` | **P3** | 静态发现 | 22 个 API Route 缺少显式 `dynamic = "force-dynamic"` | 已全量补齐（**CLOSED**） |
| `DEF-RC-004` | **P3** | UI 审查 | 缺少静态 `/icon.svg` 致控制台 404 及更新中心标签文案微调 | 已补 `src/app/icon.svg` 并同步文案，Chromium 实机零控制台报错（**CLOSED**） |

---

## 三、公网安全渗透专项实测清单（`https://staging.hellopit.com`）

| 安全检查项 | 实机测试手法与期望边界 | 实测结果 |
| :--- | :--- | :---: |
| **CSRF 与同源防护** | 跨源/伪造 `Origin` 发起写接口请求 | 严格拦截返回 **`403`** |
| **管理面与角色越权** | 非 Admin Member 访问 `/api/v1/admin/updates`、企业 `Editor` 接单/窥探意向、跨 Node Moderator 处置 | 全部被拒（`403` / 零企业卖方数据泄漏） |
| **SSRF 防护** | 通过 `PATCH /api/v1/admin/updates/settings` 探测内网与环回地址 | 全部返回 **`400`** 拦截 |
| **SQL 注入与全文检索转义** | 搜索框提交 SQLi 载荷 | 正常参数化安全返回 **`200`**，无异常/泄露 |
| **登录防爆破与敏感重验证** | 连续错密登录与未重验证账户注销 | 第 10 次触发 **`429 RATE_LIMITED`**；注销未重验证返 **`403 REAUTH_REQUIRED`** |
| **媒体 XSS 与 SVG 拦截** | 上传 SVG 及伪造 Magic Bytes 文件；检查公网合法 WebP 访问响应头 | SVG 与伪造文件被拒；合法 `_media/*` Caddy 强制带 `Content-Security-Policy: default-src 'none'; sandbox` 与 `nosniff` |
| **响应缓存隔离** | 全站 API 响应头检查 | 统一返回 `Cache-Control: private, no-store`，防止 CDN/反代误缓存私有会话状态 |
