# 09 — RC 实机验收缺陷发现与修复闭环日志（`v2.0.0-rc.1`）

本日志如实记录 RC 验收分支 `rc/v2.0.0-rc.1` 在本地静态审计、实时部署及 `https://staging.hellopit.com` 实机全链路验收期间发现的所有真实缺陷、处置过程、回归测试与最终验证状态。

---

## 一、实机阶段发现并已闭环修复的缺陷（Code Defects）

| 缺陷编号 | 级别 | 发现阶段 | 受影响组件 / 文件 | 根因分析 | 修复方案 | 回归测试与实机复验 | 状态 |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :---: |
| **`DEF-RC-005`** | **P0** | 实机 Step 3B 在线升级与故障自动回滚演练 | [src/updater/driver.ts](file:///D:/Project/www.hellopit.com/src/updater/driver.ts) | `hellopit-updater.service` 启动期通过 `EnvironmentFile` 将初始 `HELLOPIT_APP_VERSION` 注入守护进程 `process.env`；`DockerComposeUpdateDriver.runCompose()` 未显式覆写该变量，受 Docker Compose 插值优先级影响，父进程旧环境覆写了 `--env-file` 中的新版本号，导致 `docker compose up -d` 仍启动旧镜像容器；且 `verifyHealthAndCoreEndpoints(targetVersion)` 未校检 `/api/health` 返回的 `version` 字段。 | 新增并导出 `buildComposeEnvForVersion()` 在每次迁移、重建、回滚时将 `targetVersion` 显式写入子进程 env（未指定则剔除旧变量），并在 `verifyHealthAndCoreEndpoints()` 中强制校验 `json.status === "ok" && json.version === targetVersion`。 | 1. 新增回归单测 [rc-update-driver.unit.test.ts](file:///D:/Project/www.hellopit.com/tests/unit/rc-update-driver.unit.test.ts)（`4/4` PASS）；<br>2. 重新部署 Staging 并重跑 `hp_step3b_online_update.mjs`：`docker inspect` 确认容器镜像真实完成 `2.0.0 -> 2.0.1` 切换，`2.0.2` 503 镜像被健康检查拦截并返回 `rolled_back`，镜像真实回退 `hellopit:2.0.1` 且业务数据零丢失。 | **已修复并复验通过** |
| **`DEF-RC-001`** | **P1** | 实机 Mailpit 异步通知邮件验收 | [src/shared/queue/index.ts](file:///D:/Project/www.hellopit.com/src/shared/queue/index.ts) (`createQueueClient().enqueue`) | 此前集成测试直接调用 `executeWorkerJobPayload()`，未经过真实 `BullMQ Queue.add()`。生产实际 Worker 派发 Outbox 事件时，BullMQ v5 对非三段式包含 `:` 的自定义 `jobId`（如 `outbox-reply_notify:<id>`、`outbox-upvote_notify:<id>`）强制抛出 `Error: Custom Id cannot contain :`，导致通知与交易异步事件重试 5 次后全部跌入 `dead_letter`。 | 新增双射转义函数 `sanitizeQueueJobId(rawJobId)`（`_` -> `_u`, `:` -> `_c`）并在 `createQueueClient().enqueue()` 中统一清洗 `jobId`，确保零冒号且严格保持不同 `idempotencyKey` 间的一一映射无碰撞。 | 1. 新增真实 Redis/BullMQ 含冒号任务回归测试 [worker-outbox.integration.test.ts](file:///D:/Project/www.hellopit.com/tests/integration/worker-outbox.integration.test.ts)（7/7 PASS）；<br>2. Staging 重建部署后实机收到 `community.topic_reply` 真实 SMTP 邮件且 `outbox_events` 零 `dead_letter`。 | **已修复并复验通过** |
| **`DEF-RC-002`** | **P1** | 实机商家认证材料 `FormData` 上传 | [evidence/route.ts](file:///D:/Project/www.hellopit.com/src/app/api/v1/merchants/[publicId]/evidence/route.ts) | 路由内部支持 `multipart/form-data` 解析，但入口误用了默认启用 `requireJsonContentType: true` 的 `enforceCsrf(request)`，导致浏览器 `FormData` 上传请求在进入解析分支前直接被拒绝并返回 `415 INVALID_CONTENT_TYPE`。 | 调用 `enforceCsrf(request, { requireJsonContentType: false })` 保持同源 `Origin/Referer` 校验，并在路由内显式分流 `multipart/form-data` 与 `application/json`，对 `text/plain` 等简单表单类型仍严格拒绝返回 `415`。 | 1. 在 [v2-t10-merchant-verification.http.test.ts](file:///D:/Project/www.hellopit.com/tests/http/v2-t10-merchant-verification.http.test.ts) 新增 `FormData` 201 成功与 `text/plain` 415 拒绝回归用例；<br>2. Staging 实机 `POST /evidence` 返回 201 且成功加密写入私有 S3 桶。 | **已修复并复验通过** |
| **`DEF-RC-003`** | **P1** | 实机 SSRF 安全渗透测试 | [src/modules/updater/service.ts](file:///D:/Project/www.hellopit.com/src/modules/updater/service.ts) (`isAllowedManifestUrl`) | 原实现在未区分配置来源的情况下对 `http://127.0.0.1` 与 `http://localhost` 全量放行，导致具有 Admin 会话的请求可通过 `PATCH /api/v1/admin/updates/settings` 将内部服务探测地址（如 `http://127.0.0.1:8025/api/v1/messages`）写入更新源配置。 | 新增 `isPrivateOrLoopbackHost()` 全面拦截 `localhost`、`*.local`、`0.0.0.0`、`127.0.0.0/8`、`169.254.0.0/16`、`10/172.16-31/192.168`、`::1`、`fe80::` 等地址；`PATCH /api/v1/admin/updates/settings` 仅允许公网 HTTPS，仅当值来自运维只读环境变量 `UPDATE_MANIFEST_URL` 时方才允许受控环回测试地址。 | 1. 在 [rc-setup-and-updates.http.test.ts](file:///D:/Project/www.hellopit.com/tests/http/rc-setup-and-updates.http.test.ts) 增补 5 组 SSRF URL `400` 拦截回归用例；<br>2. Staging 实机所有 SSRF 探测全部返回 `400`。 | **已修复并复验通过** |
| **`DEF-RC-004`** | **P3** | 跨浏览器 UI 控制台审查 | [src/app/icon.svg](file:///D:/Project/www.hellopit.com/src/app/icon.svg) / [AdminUpdatesClient.tsx](file:///D:/Project/www.hellopit.com/src/components/admin/AdminUpdatesClient.tsx) | 1. 站点缺少默认 `/favicon.ico` 或 `/icon.svg`，Chromium 访问主题页在控制台产生一条资源 `404` 报错；<br>2. 修复 `DEF-RC-003` 后，`/admin/updates` 表单标签仍残余「或本地测试环回」过时提示语。 | 1. 新增静态 [src/app/icon.svg](file:///D:/Project/www.hellopit.com/src/app/icon.svg)；<br>2. 更新 `AdminUpdatesClient.tsx` 文案为「官方更新清单地址（仅支持公网 HTTPS）」。 | 实机 Playwright 复验 `/t/5ugbnxtpttqz` 返回 HTTP `200`、`/icon.svg` 返回 `200`，`consoleErrors: []`、`pageErrors: []`、`httpErrors: []`；重抓 `/admin/updates` 截图确认新标签已生效。 | **已修复并复验通过** |

---

## 二、前期全量源码静态审计发现与处理汇总（Phase 1 → Phase 4）

| 审计编号 | 级别 | 问题描述 | 处理结论 |
| :--- | :---: | :--- | :--- |
| `AUD-P0-01` | **P0** | 缺少安装后首位 Super Admin 受控初始化流程及后台在线更新中心 | 已新增 `/setup`、Bootstrap Token CLI、管理员用户名受限登录、Batch 白名单管理，以及独立 `src/updater/` 与 `/admin/updates` 完整交付并实机验收 |
| `AUD-P1-01` | **P1** | 生产环境下身份 HMAC/加密私钥若使用默认开发占位串无显式诊断标记 | 新增 `areProductionSecretsHardened()` 并在 `/api/health` 输出 `secretsHardened` 与 `checks.secrets` 运行时告警/状态 |
| `AUD-P1-02` | **P1** | `POST /api/v1/admin/email-allowlist` 缺少强制重验证守卫 | 已升级为 `requireVerifiedAdminReauthenticated(request)` 并通过实机 403/201 核验 |
| `AUD-P1-03` | **P1** | `zod` DoS 公告要求全部数组校验强制受限 `.max()` | 已排查全库并对 `notifications/email/preferences` 与 `v1-defaults.ts` 补齐数组最大长度上限 |
| `AUD-P2-01` | **P2** | `src/shared/copy/zh-CN.ts` 残余 V1 早期「即将上线」占位引导词 | 已替换为正式产品文案，同时保持 `en.ts` 有意省略 2 项 key 的中文回退契约 |
| `AUD-P2-02` | **P2** | `email/unsubscribe` `POST` 免 CSRF 风险核验 | 确认系 RFC 8058 一键退订强制要求（第三方 MUA 无同源 Origin + 高熵 token 鉴权 + GET 只读） |
| `AUD-P3-01` | **P3** | 22 个 API Route 显式缺少 `force-dynamic` 声明 | 已全部补齐 `export const dynamic = "force-dynamic"` |

---

## 三、澄清记录（验证脚本对齐项，非代码缺陷）

以下现象均系测试断言书写与系统既有严格规范对齐所致，非源码实现错误：
1. **Editor 访问 `GET /api/v1/trade-topics/[id]/intents` 返回 `200`**：源码 `listTopicTradeIntentsForViewer` 严格通过 `listTradeAuthorizedMerchantIdsForAccount` 排除 `editor`，对 `editor` 返回其个人发起列表空数组 `{ items: [] }`，零泄露企业卖方收到的交易意向；且 `POST /accept` 返回 `403`。
2. **首次 `POST /api/v1/engagement/checkin` 返回 `CREDIT_POLICY_NOT_CONFIGURED`**：符合部署配置门禁基线（未审批积分策略禁止硬编码默认数值）；经 Admin `/api/v1/admin/configs` 配置 `engagement.credit_policy` 后签到与账本恢复正常。
3. **注册第 10 次触发 `429 RATE_LIMITED` / 删除未重验证触发 `403 REAUTH_REQUIRED`**：均为生产防刷与高敏操作二次认证安全机制真实生效表现。
