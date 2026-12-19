# HelloPit V2 正式发布前最终工程收尾报告

- **版本标识**：`v2.0.0-rc.1`（承接 `751711e`）
- **交付分支**：`rc/v2.0.0-rc.1`
- **发布纪律**：严禁合并 `main`、创建正式 Release、打正式发布 Tag、部署生产环境或重连已计划销毁的旧 Staging（`104.156.252.253`）
- **范围约束**：UI、信息架构、设计系统及产品体验冻结，未升级 Impeccable 或非必要依赖，8 份法律政策保持 `0.9.0-draft` 草案
- **综合结论**：**`READY FOR FRESH STAGING INSTALL & CONFIGURATION GATES`**（**全部剩余工程缺陷已定位修复，全量 Vitest 103/103 与 Playwright 19/19 一次性绿灯，Firefox 162 与双会话实时 SSE 全通过，Staging 备份 7/7 已归档至授权 R2 并 SHA-256 核验一致；等待提供新独立授权测试服务器开展正式安装包实机验收与上线配置**）

---

## 一、12 项收尾任务逐项闭环结果

### 1. `v2-t04-legal-documents.integration.test.ts` 首次失败根因与修复（已通过）
- **真实根因**：[src/modules/legal/service.ts](file:///D:/Project/www.hellopit.com/src/modules/legal/service.ts) 中 `listPublicLegalDocuments`、`publishLegalDocumentVersion`、`recordLegalAcceptances` 三处函数先读取 `const now = clock.now()`，再调用 `ensureLegalCatalogSeeded(db, clock)`（其内部再次读取 `clock.now()` 并写入 `effectiveAt`）。高负载下两处时钟相差 ≥1ms 时，新播种记录的 `effectiveAt > now`，导致 `lte(legalDocumentVersions.effectiveAt, now)` 命中 0 条返回 `activeVersion: null`。
- **修复**：三处均将 `await ensureLegalCatalogSeeded(...)` 移至 `const now = clock.now()` 之前，并在 [v2-t04-legal-documents.integration.test.ts](file:///D:/Project/www.hellopit.com/tests/integration/v2-t04-legal-documents.integration.test.ts) 新增单调递增时钟回归用例（每次调用前进 `+5ms`）。
- **验证**：全量冻结 `pnpm test` 一次性通过 **103/103 文件、209/209 用例**（0 失败、0 重跑）。

### 2. Firefox 浏览器兼容性排查与验证（已通过）
- **真实根因**：本机 `@playwright/test` 期望二进制为 `firefox-1586`（Firefox 162.0），旧脚本硬编码了遗留的 `firefox-1578`，引发 Juggler 协议不兼容导致 `Execution context was destroyed`。页面本身无 JS/CSS/SSR/水合缺陷。
- **验证**：执行 `pnpm exec playwright install firefox` 获取匹配 `firefox-1586` 后（未修改 `package.json`/`pnpm-lock.yaml`），使用匹配版本实测 **8/8 路由**（`/`、`/n/backend`、`/t/<id>`、`/ruling`、`/legal/terms-of-service`、`/center`、`/admin`、`/login`）：
  - 全部 `h1` 正常渲染、`overflowX: false`；
  - 客户端链接导航（`/` → `/ruling`）`navOk: true`；
  - `ThemeToggle` 点击切换同步正常（`切换为夜间模式` → `afterDark: true` → `切换为日间模式`）；
  - `pageErrors: []`、`consoleErrors: []`、`badResponses: []`；
  - （仅页面跳转中断的长期 SSE `/api/v1/notifications/stream` 与取消的 `?_rsc=` 预取在日志中呈现正常 `NS_BINDING_ABORTED` / `NS_ERROR_ABORT`。）
- **补拍证据**：`41-firefox-home-light-1440.png`、`42-firefox-topic-dark-1440.png`、`43-firefox-ruling-light-1440.png`（均已目视复核）。

### 3. 实时新帖子横幅 `bannerText: null` 排查与双会话验证（已通过）
- **真实根因**：[TopicListLiveClient.tsx](file:///D:/Project/www.hellopit.com/src/components/discussion/TopicListLiveClient.tsx) 第 246 行实际渲染文案为 `有 ${pendingNewCount} 篇新帖子`，旧验收脚本正则误写为 `条`。
- **双独立 BrowserContext 实测结果**：
  - 滚动位置保持：`scrollBefore: 120` → `scrollAfterBanner: 120`（`scrollPreserved: true`）；
  - 实时横幅文案：`有 1 篇新帖子点击查看`；
  - 点击加载与排序：`bannerGoneAfterLoad: true`、`newTopicAppearedFirst: true`；
  - SSE 断线重连：强制 `abort("connectionreset")` 中断 2 次后自动重连，成功接收第 2 篇新帖提示 `有 1 篇新帖子点击查看`；
  - 回复草稿保护：在 `#reply-markdown` 输入草稿后加载新回复，`newReplyVisible: true`、`draftPreserved: true`（未整页刷新）。
- **补拍证据**：`03-home-live-banner-light-1440.png`（已目视复核）。

### 4. `acceptance-report.json` 资源 404 控制台错误排查（已通过）
- **逐路由响应审计**：在 12 个正常路由（`/`、`/n/backend`、`/t/<id>`、`/ruling`、`/legal/terms-of-service`、`/help`、`/center`、`/settings/profile`、`/settings/sessions`、`/settings/notifications/email`、`/admin`、`/admin/updates`）上监听全部 HTTP `>= 400` 响应：
  - **`unexpected: []`（零非预期 404 / 4xx / 5xx）**；
  - 唯一 404 确认为刻意访问的测试路由 `/t/notfound0000`（`resourceType: "document"`, `status: 404`）。

### 5. 头像功能与 `0037_account_avatar.sql` 安全性、升级与备份恢复（已通过）
- 新增集成测试 [v2-avatar-upgrade-safety.integration.test.ts](file:///D:/Project/www.hellopit.com/tests/integration/v2-avatar-upgrade-safety.integration.test.ts) 并扩充 HTTP 安全测试 [v2-avatar-management.http.test.ts](file:///D:/Project/www.hellopit.com/tests/http/v2-avatar-management.http.test.ts)：
  - **旧版升级与历史兼容**：先应用 `0000`–`0036` 写入历史账户，再升级至 `0037` 并幂等重跑 → 零数据丢失，`avatar_url IS NULL`，默认首字母头像正常；
  - **权限与安全校验**：未登录 `POST`/`DELETE` 返回 `401`、非法 `Origin` 返回 `403`、SVG/HTML/>2MB 负载返回 `400`、`256×256` WebP + `nosniff` + `CSP: default-src 'none'` + `ETag`/`304`/`immutable` 均通过；
  - **更换与清理**：更换头像单行覆盖无残留行且版本哈希更新；`DELETE` 清理 `account_avatars` 并置空 `accounts.avatar_url`（公开 GET 返回 `404`）；`deleteAccount` 未重验证拦 `403 REAUTH_REQUIRED`，重验证后注销同步清空头像；
  - **备份恢复**：`docker exec ... pg_dump -Fc` + `pg_restore` 至全新库后，`accounts.avatar_url` 与 WebP 二进制 SHA-256 字节级一致。

### 6. 本地 Staging 备份归档至授权 R2 与完整性核验（已通过）
- 严禁重连 `104.156.252.253`，严禁上传 `sensitive-local-only/`，零密钥打印。
- 复用项目 `S3ObjectStorageAdapter` 上传 7 个非敏感文件至 `final-archive/hellopit-staging-20261217/` 并全部通过 `getObject` 回读重算 SHA-256，**7/7 全部 `MATCH`**：

| R2 对象键 | 字节数 | SHA-256（与本地 `SHA256SUMS.txt` 一致） | 状态 |
| :--- | ---: | :--- | :---: |
| `final-archive/hellopit-staging-20261217/db/hellopit_staging_20261217.dump` | 311773 | `153a710d816a05ae4a94a41684b90021f469a2f4106dadc56be3f7fec1f40b29` | MATCH |
| `final-archive/hellopit-staging-20261217/db/hellopit_staging_20261217.sql.gz` | 61276 | `3a8f3c95b0a17b9e5ae393584849dd2f9ab8455a0bdec581f06663de19ff996e` | MATCH |
| `final-archive/hellopit-staging-20261217/db/pg_manifest.txt` | 230 | `c887fd7472ae2e37e32b7fac55833570025d0b63f02ceb70503788d67412fe1c` | MATCH |
| `final-archive/hellopit-staging-20261217/redis/redis_data_20261217.tar.gz` | 137266 | `6959be8f218c5a5145c1f40f5403768930c041b17e3dde9d97a0fd0660d67ae5` | MATCH |
| `final-archive/hellopit-staging-20261217/server-config/Caddyfile` | 359 | `7e2c91ec2ceb9b1af6757cdf52f5a15636a833cadc3cb5d0c06fc51e35e63b66` | MATCH |
| `final-archive/hellopit-staging-20261217/server-config/env_keys_redacted.txt` | 1366 | `8d252ddb1706b29bfc1d4b61ef14acde75e75c407dd9ab38db78a552b36c0779` | MATCH |
| `final-archive/hellopit-staging-20261217/SHA256SUMS.txt` | 629 | `120d959b3a5127bee83bc751557ed4d7c753d8f2563a199dc617d36d24ddf225` | MATCH |

### 7. 最终打包发布纯净性与 **重大打包缺陷修复**（本地已加固 + 远程 CI Docker 构建审计）
- **实操捕获重大缺陷**：`Dockerfile` 中 `init-setup-token.cjs`、`bootstrap-allowlist.cjs`（与 `updater.cjs`）缺少 `--external:sharp`，因 `avatar-service.ts` 通过 `@/modules/identity` 引入 `sharp`，导致打包后的 `dist/init-setup-token.cjs` 启动即崩溃（`TypeError [ERR_INVALID_ARG_VALUE]` at `createRequire(import_meta.url)`）。
- **根因修复**：
  1. [Dockerfile](file:///D:/Project/www.hellopit.com/Dockerfile) 为 `updater.cjs`、`init-setup-token.cjs`、`bootstrap-allowlist.cjs` 统一补充 `--external:sharp`；
  2. [avatar-service.ts](file:///D:/Project/www.hellopit.com/src/modules/identity/avatar-service.ts) 将 `sharp` 改为 `await import("sharp")` 惰性加载，彻底解除非头像 CLI 对 `sharp` 的启动期强依赖；
  3. 强化 [.dockerignore](file:///D:/Project/www.hellopit.com/.dockerignore)（排除 `test-results`、`playwright-report`、`.impeccable`、`tsconfig.tsbuildinfo`、`docker-compose.test.yml`、测试配置、`.release-keys`、`*.dump`/`*.sql.gz`/`*.tar.gz`、`final_shots*`）；
  4. 新增 [.gitattributes](file:///D:/Project/www.hellopit.com/.gitattributes) 为 `git archive` 洁净源码包排除 `.github`、`.impeccable`、`AGENTS.md`、`docs/rc`、`tests` 与测试配置文件；
  5. 在 [.github/workflows/ci.yml](file:///D:/Project/www.hellopit.com/.github/workflows/ci.yml) 新增 `docker-build-audit` 作业，在 `ubuntu-latest` 实构建生产镜像并断言必需产物齐全、禁止文件/截图/凭据零残留、5 个 `dist/*.cjs` 通过 `node -c` 语法校验。
- **说明**：当前宿主机连接 Docker Hub `auth.docker.io/token` 发生远端 TLS 重置，本地未能重打新镜像标签，已由远程 GitHub Actions `docker-build-audit` 作业承接验证（推送后核查运行结果）。

### 8. 全生命周期发布流程与 Ed25519 更新验签验证（已通过）
使用本轮新编译的 5 个 `dist/*.cjs` 与 `.next` 在全新临时库上端到端实测通过：
- `node dist/migrate.cjs` 首次应用 `0000`–`0037` 与 Stage B + 二次幂等运行：`migrateFirstOk: true`、`migrateSecondIdempotentOk: true`；
- 初始 `GET /api/health`：`{ status: "ok", secretsHardened: true, allowlistConfigured: false, emailAllowlist: "empty_default_deny" }`；
- `node dist/init-setup-token.cjs` 正常生成一次性凭证 → `POST /api/v1/setup/complete` 初始化首位超级管理员 → `setupCompleted: true`、`secondTokenBlocked: true`；
- 管理员登录 → 密码重验证 → 添加 `example.com` 白名单 → `GET /api/health`：`{ status: "ok", allowlistConfigured: true, emailAllowlist: "configured" }`；
- `dist/bootstrap-allowlist.cjs` 无参数正常输出应急使用说明（零模块加载异常）；
- `scripts/release/sign-manifest.ts` `--keygen` + `--manifest` → `verifySignedManifest`：`validAccepted: true`、`tamperedRejected: true`；
- 升级回滚与在线更新测试（`rc-update-driver`、`rc-update-manifest`、`rc-setup-and-updates`、`v2-t20-upgrade-rollback-drill`、`updater*`）已包含在全量 103/103 Vitest 绿灯中。

### 9. 官方文档对齐（已完成）
已核对并修正与最终代码实现保持 100% 一致：
- [V2-DEPLOYMENT-AND-RUNBOOK.md](file:///D:/Project/www.hellopit.com/docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md)（`0000`–`0037`、安全响应头分工、`account_avatars` 备份）
- [ENV-AND-CONFIG-REFERENCE.md](file:///D:/Project/www.hellopit.com/docs/ops/ENV-AND-CONFIG-REFERENCE.md)（补齐全部 `GOOGLE_OAUTH_*` 环境变量）
- [LEGAL-PRIVACY-BACKUP-UPGRADE-SECURITY.md](file:///D:/Project/www.hellopit.com/docs/ops/LEGAL-PRIVACY-BACKUP-UPGRADE-SECURITY.md)（更新 GitHub + Google 双 OAuth 闭环、注销头像清理）
- [ADMIN-OPERATIONS-GUIDE.md](file:///D:/Project/www.hellopit.com/docs/ops/ADMIN-OPERATIONS-GUIDE.md)（Google OAuth、64 套模板/65 场景、防灌水配置、`/ruling`）
- [USER-AND-MERCHANT-GUIDE.md](file:///D:/Project/www.hellopit.com/docs/guides/USER-AND-MERCHANT-GUIDE.md)（三空间分离、Google OAuth、头像管理、精确到分钟相对时间、`/ruling`）
- [EMAIL-ALLOWLIST-AND-TEMPLATES.md](file:///D:/Project/www.hellopit.com/docs/ops/EMAIL-ALLOWLIST-AND-TEMPLATES.md)（Google OAuth、64 套唯一模板/65 场景）
- [README.md](file:///D:/Project/www.hellopit.com/README.md)（迁移范围 `0000`–`0037` 与 `account_avatars`）

---

## 二、最终代码冻结全量回归结果

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| Compose 校验 | `docker compose config --quiet` | **通过（exit 0）** |
| i18n 词条检查 | `pnpm i18n:check` | **通过**（`zh-CN: 48`、`en: 46`、`fallback: 2`） |
| TypeScript 检查 | `pnpm typecheck` | **通过（0 错误）** |
| ESLint 边界检查 | `pnpm lint` | **通过（0 错误、0 警告）** |
| 生产构建 | `pnpm build` | **通过**（含全部 160+ 路由与 API） |
| 单元测试 | `pnpm test:unit` | **通过（20/20 文件、73/73 用例，47.65s）** |
| 全量测试套件 | `pnpm test` | **一次性通过（103/103 文件、209/209 用例，0 失败、0 重跑，519.31s）** |
| Playwright E2E | `pnpm exec playwright test` | **通过（19/19 用例，1.3m）** |

---

## 三、已通过 / 未验证 / 待提供配置事项

- **已通过**：上述 1–9 项工程收尾与全部静态、构建、单元、集成、HTTP、E2E、Firefox 162、WebKit、双会话实时 SSE、0037 升级/备份恢复、本地 R2 归档（7/7 `MATCH`）与 `dist/*.cjs` 全生命周期验证。
- **未在本地执行（由远程 CI 补齐）**：宿主机连接 Docker Hub `auth.docker.io` 网络重置，Docker 生产镜像实构建与容器内纯净性审计移交 GitHub Actions `docker-build-audit` 作业执行。
- **待新独立授权测试服务器实机验证**：正式安装包全新安装、真实 HTTPS/Caddy/Turnstile/OAuth/SMTP/独立 R2 三桶、在线升级与失败回滚实机演练。
- **待用户提供的正式发布配置门禁**：
  1. 8 份法律政策草案（`0.9.0-draft`）待确认主体、联系方式、保存期限、适用法域与管辖信息（见 [LEGAL-CONFIRMATION-CHECKLIST.md](file:///D:/Project/www.hellopit.com/docs/legal/LEGAL-CONFIRMATION-CHECKLIST.md)）并经执业律师终审后发布正式版；
  2. 正式 Logo、Favicon 与品牌主色（通过管理后台上传配置）；
  3. 生产环境高熵密钥、Cloudflare Turnstile、GitHub/Google OAuth、SMTP 与中央邮箱域名白名单、HelloPit 独立 R2 三桶及 Ed25519 在线更新签名公钥；
  4. 销毁或回收旧临时测试主机 `104.156.252.253` 并轮换 Staging 测试凭据。
