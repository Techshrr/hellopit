# 08 — 隔离在线更新、Ed25519 验签与故障自动回滚验收报告（`v2.0.0-rc.1`）

> **验收模式**：`https://staging.hellopit.com` 上启用独立隔离的宿主机特权守护进程 `hellopit-updater.service`（`dist/updater.cjs`），Web 容器全程不挂载 `/var/run/docker.sock`、不持有 Shell/Docker CLI 权限。  
> **实机脚本证据**：`hp_step3b_online_update.mjs` 全周期真实镜像升级、篡改拦截与故障自动回滚实测记录（`runPublicId`: `lokda974bnjw`, `oohiazdkmpgs`, `6zslchbb70ab`）。

---

## 一、实机全链路验收场景与结果汇总

演练前基线检查确认 `web` 容器运行镜像 `hellopit:2.0.0`、`/api/health` 返回 `version: "2.0.0"`，核心 7 张业务表基线行数固定（`accounts: 96`, `topics: 45`, `replies: 29`, `merchants: 20`, `trade_intents: 13`, `trade_transactions: 11`, `trade_reviews: 10`, `moderation_logs: 79`）。

| 验收场景 | 触发与真实执行细节 | 数据库 / 容器实测结果 | 结论 |
| :--- | :--- | :--- | :---: |
| **权限隔离校验** | 普通 Member (`bob`) 请求 `GET /api/v1/admin/updates` | 直接返回 **`403`**，Web 容器无 Docker 权限 | **PASS** |
| **正常在线升级 (`2.0.0 -> 2.0.1`)** | Admin 提交签名清单检查（`sequence: 401`, Ed25519 验签）、预检与重验证后入队升级单 `lokda974bnjw`（9 步全日志）：`pg_dump -Fc` 自动备份（`383 KB` 量级落入 `/opt/hellopit/backups/hellopit_pre_update_lokda974bnjw.dump`）→ 下载校验 SHA-256（`a51443c8...bdf0`）→ 开启维护模式 → `docker load` 与切换环境 → 两阶段迁移 → 重建 `web` / `worker` → 探针恢复 | 工单状态 **`succeeded`**；`docker inspect` 验证运行容器镜像已真实切换为 **`hellopit:2.0.1`**；`/api/health` 返回 **`2.0.1`**；全业务表零丢失 | **PASS** |
| **恶意篡改制品拦截 (`2.0.2` Tamper)** | 使用错误预期 SHA-256（`ffff...`）与被篡改制品包触发更新 `oohiazdkmpgs` | Updater 在切换程序前校检发现实际哈希 `af3b51c0...87a1` 不匹配，立即置 **`failed`**、关闭维护模式、保留容器镜像在 **`hellopit:2.0.1`** | **PASS** |
| **故障镜像自动回滚 (`2.0.2` 503)** | 构建 `/app/server.js` 恒返回 HTTP `503` 的真实故障镜像 `hellopit:2.0.2`（`83816c78...cd7e`）并签名下发 `sequence: 403`；升级单 `6zslchbb70ab` 真实切换到 `hellopit:2.0.2` 并重启容器 | 健康探针连续探测超时后捕获 **`Health check failed after service restart: http=503`**，触发 **`rolling_back`** 回退并重建容器，工单终态 **`rolled_back`**，维护模式自动解除；`docker inspect` 确认容器镜像已真正回退为 **`hellopit:2.0.1`**、`/api/health` 返回 `2.0.1`、7 张业务表零损失 | **PASS** |
| **防降级校验（`2.0.1 -> 2.0.0`）** | 在 `2.0.1` 运行状态下提交历史旧版本 `2.0.0` 签名清单 | 被 `POST /api/v1/admin/updates/check` 拒绝并返回 **`禁止将系统从 2.0.1 降级至旧版本 2.0.0`** | **PASS** |
| **无效签名 / SSRF 拦截** | 测试非配对私钥签名清单与 `http://127.0.0.1` 内网地址清单配置 | 签名校验直接阻断下载与入队；`PATCH /api/v1/admin/updates/settings` 拦截内网/环回地址返回 **`400`** | **PASS** |

---

## 二、验收过程中发现的关键实机问题与处置

1. **`DEF-RC-005`（P0）：`docker compose` 继承旧版本进程环境变量覆盖 `--env-file`**
   - **现象**：首次演练故障 `2.0.2` 自动回滚时，虽然 `.env` 已写入 `HELLOPIT_APP_VERSION=2.0.2`，但由于 `systemd` 在守护进程启动时向 `process.env` 注入了初始 `HELLOPIT_APP_VERSION`，`Docker Compose` 插值优先级导致子进程继续用旧 `process.env` 启动旧镜像，却让容器内读取新 `.env` 上报新版本号，形成「假切换」。
   - **修复与复验**：在 [src/updater/driver.ts](file:///D:/Project/www.hellopit.com/src/updater/driver.ts) 新增 `buildComposeEnvForVersion()` 显式以 `targetVersion` 覆写子进程环境，并在 `verifyHealthAndCoreEndpoints(targetVersion)` 中强制校检 `/api/health` 返回的 `json.version === targetVersion`；补充单元测试 `tests/unit/rc-update-driver.unit.test.ts`（`4/4` 通过），同步至 Staging 重建后完成上方真实 `hellopit:2.0.1 -> hellopit:2.0.2 (503) -> hellopit:2.0.1` 容器级自动回滚闭环验证。
2. **Linux `systemd` `EnvironmentFile` PEM 公钥转义注意点**
   - 发现 Ubuntu `systemd` 默认会将 `EnvironmentFile` 中未引号包裹的 `\n` 剥离反斜杠，破坏 `UPDATE_TRUSTED_PUBLIC_KEY_PEM`。已在 Staging `/opt/hellopit/updater.env` 改用双引号加双反斜杠（`"-----BEGIN PUBLIC KEY-----\\n...\\n-----END PUBLIC KEY-----"`），并写入 [ONLINE-UPDATE-SYSTEM.md](file:///D:/Project/www.hellopit.com/docs/ops/ONLINE-UPDATE-SYSTEM.md) 第 5 节运维规范。
