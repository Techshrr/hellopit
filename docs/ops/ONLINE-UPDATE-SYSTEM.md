# HelloPit 在线更新系统架构、协议规范与升级恢复手册

> **源码边界**：业务逻辑归属独立模块 `src/modules/updater/`（受 `eslint.config.mjs` 12 模块边界保护）；特权执行器归属独立守护进程 `src/updater/`（打包产物 `dist/updater.cjs`）。

---

## 1. 安全隔离架构（Web 与特权更新进程彻底解耦）

HelloPit 严格禁止 Web HTTP 进程拥有 Shell 执行权限、挂载 `/var/run/docker.sock` 或调用 Docker CLI，从而杜绝 Web 漏洞演变为全机房 RCE：

```
[Admin 浏览器 /admin/updates]
       │ HTTPS + Session + CSRF + Password Reauth
       ▼
[Web 进程 (Next.js Standalone)]  ── 仅做 Ed25519 验签、预检与写入排队工单 (queued)
       │                            (system_update_runs_single_active_uq 单活跃部分唯一索引)
       ▼
[PostgreSQL 17]  ◀─── [Worker 进程] 每 12h Pull 拉取更新清单（零 PII 上报 + 指数退避）
       │
       ▼ 轮询认领 queued 工单 & 独立二次验签
[独立隔离 hellopit-updater 进程 (dist/updater.cjs)]
       └── 仅调用白名单化 execFile 参数数组（pg_dump / docker / docker compose），无 shell=true
```

---

## 2. 官方更新清单与 Ed25519 数字签名规范

官方更新服务发布的清单 JSON（通过受控公网 `https://` 拉取；仅运维只读环境变量 `UPDATE_MANIFEST_URL` 可显式配置本地测试环回地址）必须满足以下完整字段契约（`signedUpdateManifestSchema`）：

- `version`（语义化版本）、`channel`（`stable` | `preview`，Preview 默认关闭）、`releaseDate`、`releaseNotes`、`securitySeverity`；
- `minimumSupportedVersion`、`supportedUpgradePaths`（显式升级路径白名单）；
- `requiredDatabaseVersion` 与 `migrationInfo`（`hasSchemaChanges`、`expandContractOnly` **必须为 `true`**、`notes`）；
- `dockerImage`、`dockerImageDigest`（`sha256:...`）、`artifactUrl`、`artifactSha256`（64 位十六进制）；
- `compatibility`（`postgresMinMajor`、`redisMinMajor`、`breakingChanges`）；
- `sequence`（单调递增防重放序号）、`keyId`（内置公钥索引）、`signature`（Ed25519 Base64 签名）。

### 防重放、防降级与零隐私泄漏原则
1. **Canonical JSON + Ed25519 验签**：除 `signature` 外按键名全树递归排序规范化 JSON 后使用内置公钥验证签名；系统镜像内绝不含任何官方签名私钥。
2. **防降级 & 防重放**：`version < currentVersion` 或 `sequence < 已见最新 sequence` 立即拦截。
3. **绝对零遥测**：检测请求仅附带 `User-Agent: HelloPit-Updater/<version>`，严禁上传用户邮箱、域名清单、业务数据或环境变量凭证。
4. **离线签发工具**：官方发布环境使用 `tsx scripts/release/sign-manifest.ts --keygen` 与 `--manifest ... --private-key ...` 离线生成签名清单。

---

## 3. 14 步在线升级流程与手动升级 SOP

### 3.1 管理员在线升级 14 步（全状态记入 `system_update_runs`）
1. Worker（每 12 小时）或管理员点击「立即检查更新」拉取并验证签名清单（异常按指数退避，不影响主站）；
2. 管理员查阅更新日志、安全等级与数据库迁移说明；
3. 管理员点击「执行兼容性预检」（核对磁盘 >= `UPDATE_MIN_DISK_FREE_MB`、PG/Redis 健康、无在途任务、Expand-Contract 合规）；
4. 管理员在 `/admin/updates` 完成高敏密码重验证；
5. 提交升级工单（状态 `queued`，数据库常量表达式部分唯一索引阻塞一切重复点击与多管理员并发抢单 -> `409 UPDATE_ALREADY_IN_PROGRESS`）；
6. `hellopit-updater` 认领工单，独立二次复核磁盘空间与 Ed25519 签名；
7. 执行真实 `pg_dump -Fc` 全库备份（`backing_up`），记录 `backupPath`；
8. 下载更新制品至 `UPDATE_ARTIFACTS_DIR`（`downloading`）；
9. 流式核对制品 SHA-256（`verifying`）；
10. 开启受控维护模式 `system_maintenance_state`（`maintenance`）；
11. 载入与切换程序镜像版本（`switching`）；
12. 执行 `node dist/migrate.cjs` 完成向前兼容两阶段迁移（`migrating`）；
13. 滚动重建并启动新版 `web` 与 `worker`（`health_checking`）；
14. `/api/health` 连续探测返回 HTTP `200` (`status=ok`) 后，关闭维护模式、更新状态为 `succeeded` 并写入审计日志；**全程保留既有 PostgreSQL、Redis 与 S3 数据**。

### 3.2 手动离线升级步骤（无外网隔离环境适用）
1. 提前执行 `pg_dump -Fc` 备份全量数据库；
2. 校验发布包 `SHA256SUMS` 并导入镜像 `docker load -i hellopit-<version>.tar.gz`；
3. 更新 `.env` 或 Compose 镜像版本标签后运行：`docker compose run --rm --no-deps web node dist/migrate.cjs`；
4. 重启服务：`docker compose up -d --no-deps --force-recreate web worker` 并验收 `/api/health`。

---

## 4. Expand-Contract 迁移策略与 12 类故障自动恢复机制

1. **为什么坚持 Expand-Contract**：生产升级不依赖盲目执行 `DROP COLUMN` 反向 SQL。新增字段均设计默认值或可空，保证若新应用镜像失败回退至上一镜像版本时，旧版本代码可继续安全读写已迁移数据库（已在 `v2-t20-upgrade-rollback-drill` 实测验证）。
2. **故障自动处置边界（不删除任何业务数据）**：
   - **下载失败 / 签名无效 / SHA-256 不匹配 / 磁盘不足**：尚未切换运行镜像，直接标记 `failed`、解除维护模式并保持原系统无中断运行。
   - **迁移失败 / Web 启动失败 / Worker 启动失败 / 健康检查失败**：已切换过版本，自动转入 `rolling_back` 调用 `rollbackToPreviousVersion(previousVersion)` 重启上一可用版本容器、关闭维护模式并标记 `rolled_back`（数据库与 Redis 数据完整保留，若触发迁移失败可通过预留备份或向前修复）。
   - **进程中断或服务器意外重启**：`hellopit-updater` 启动时自动调用 `recoverInterruptedUpdateRuns`，清理遗留的中间态卡死记录并关闭维护模式，防止站点长期锁死。

---

## 5. 宿主机 `systemd` 部署注意事项（PEM 公钥换行转义）

若 `hellopit-updater` 通过 Linux `systemd` 服务以 `EnvironmentFile=` 加载多行 PEM 公钥环境变量 `UPDATE_TRUSTED_PUBLIC_KEY_PEM`：
- systemd 默认会对未经引号包裹的 `\n` 执行反斜杠转义（导致 `\n` 变成字母 `n` 从而验签失败）；
- 务必在独立 `updater.env` 中使用双引号并对换行符做双反斜杠转义：`UPDATE_TRUSTED_PUBLIC_KEY_PEM="-----BEGIN PUBLIC KEY-----\\n...\\n-----END PUBLIC KEY-----"`（或使用多行兼容引号格式），启动后可通过读取进程环境核验换行转义是否完整保留。
