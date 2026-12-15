# 07 — 数据库迁移升级与灾难恢复（DR）实机演练报告（`v2.0.0-rc.1`）

> **演练方式**：在已授权 Staging 服务器 `144.202.89.35` 对生产形态容器中的 PostgreSQL 17、Redis 7、Web/Worker 双进程与 RustFS S3 存储执行真实零删档升级及灾难备份恢复演练（所有临时演练库已在验收后彻底清理删除，未干扰 Staging 业务库数据）。

---

## 一、V1 生产结构增量升级至 V2 全量演练（PASS）

在独立临时库 `hellopit_v1_upgrade_drill` 上完整模拟真实 V1 存量用户升级至 V2：

1. **V1 基线构建与历史数据造数**：仅应用 V1 阶段迁移脚本（`drizzle/0000`–`0019`），并写入真实样式 V1 存量数据（账号 `v1_legacy_user`、主题 `v1topic00001`、线性楼层回复 `v1reply00001`）。
2. **执行 V2 两阶段迁移器（`dist/migrate.cjs`）**：顺序应用 `0020`–`0034`（共 `35` 份 PostgreSQL 迁移）及两项 Stage B 并发索引构建/外键校验。
3. **观测指标与结果**：
   - 升级迁移总耗时：**`V1_TO_V2_UPGRADE_MS = 592 ms`**；
   - `drizzle.__drizzle_migrations` 表记录数：**`35`**（100% 落账）；
   - Stage B 在线迁移步骤记录数：**`2`**；
   - `pg_index` 失效索引数（`indisvalid = false`）：**`0`**；
   - 存量数据完整性：`v1_topic_preserved = 1`、`v1_reply_preserved = 1`（零丢行、零损坏）。

---

## 二、实时在线 `pg_dump` 备份与隔离恢复演练（PASS）

1. **在线全量备份**：对活跃运行中的 Staging `hellopit` 库执行 `pg_dump -Fc`：
   - 备份耗时 **`DUMP_MS = 211 ms`**，备份包体积 **`378,954 bytes`**。
2. **隔离库灾难恢复（RTO 与十表零丢行核对）**：在全新隔离空库 `hellopit_dr_restore_drill` 上执行 `pg_restore`：
   - 恢复耗时 **`RESTORE_MS = 395 ms`**；
   - 恢复后十张核心业务表与源库逐行比对 **100% 精确一致**：

| 核心数据表 | 源库行数 | 恢复库行数 | 一致性判定 |
| :--- | :---: | :---: | :---: |
| `accounts` | `96` | `96` | **PASS** |
| `topics` | `45` | `45` | **PASS** |
| `replies` | `29` | `29` | **PASS** |
| `merchants` | `20` | `20` | **PASS** |
| `trade_intents` | `13` | `13` | **PASS** |
| `trade_transactions` | `11` | `11` | **PASS** |
| `trade_reviews` | `10` | `10` | **PASS** |
| `moderation_logs` | `66` | `66` | **PASS** |
| `legal_documents` | `8` | `8` | **PASS** |
| `email_domain_allowlist` | `3` | `3` | **PASS** |

---

## 三、Redis AOF 持久化、优雅停机（SIGTERM）与 S3 故障恢复实测

| 演练项目 | 实测过程与指标 | 结果 |
| :--- | :--- | :---: |
| **Redis AOF 重启持久化** | 触发 `BGSAVE` 并重启 `hellopit-staging-redis-1` 容器；重建前 `REDIS_DBSIZE = 409`，重启后 `REDIS_DBSIZE = 409`（`appendonly yes` 生效零丢失） | **PASS** |
| **Web 与 Worker `SIGTERM` 优雅停机** | 模拟容器重启发出 `SIGTERM`：Worker 容器内注册的优雅退出钩子在 **`5 ms`** 内完成释放队列/连接池/Redis；Web + Worker 全恢复至 `/api/health` HTTP `200` 总耗时 **`SIGTERM_RECOVERY_MS = 4715 ms`** | **PASS** |
| **RustFS 对象存储读写删恢复校验** | 执行 S3 对象真实写入（`200`）→ 读取校验内容完全一致（`200`, `contentMatch: true`）→ 删除对象（`204`）→ 二次访问返回 `404` | **PASS** |

---

## 四、数据库升级回滚策略说明（Expand-Contract 架构边界）

- HelloPit 生产迁移强制坚持 **Expand-Contract 前向兼容约束**（在在线更新清单由 `migrationInfo.expandContractOnly === true` 门禁强制校验），**不提供自动反向 `DROP COLUMN` 降级 SQL**。
- 当新版应用容器启动、迁移或健康探针失败时，系统自动或手动将应用镜像回退至上一稳定版本（老代码安全忽略向后兼容的新可空/带默认值列）；若发生极端的 Schema 破坏事故，则依据更新前自动落盘的 `/opt/hellopit/backups/hellopit_pre_update_*.dump` 全量物理快照（配合 `pg_restore` 395ms 量级恢复能力）执行受控恢复。
