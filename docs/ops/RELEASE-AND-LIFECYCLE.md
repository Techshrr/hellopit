# HelloPit 版本发布、打包制品与生命周期维护手册

---

## 1. 语义化版本规范与发布通道

1. **版本格式**：严格遵循 SemVer 2.0（`MAJOR.MINOR.PATCH` 及预发布标识 `-rc.N`），如 `2.0.0-rc.1`、`2.0.0`、`2.0.1`。同一主次修订号下遵循正式版 > 预发布版规则。
2. **发布通道（Release Channels）**：
   - **`stable`（默认开启）**：面向所有生产站点推送经过完整测试与安全审计的正式发行版。
   - **`preview`（默认关闭）**：面向测试或灰度验证节点，须由管理员在 `/admin/updates` 完成高敏重验证并显式勾选风险确认后方可启用。

---

## 2. 候选与正式发布制品清单规范

每一次正式发布（含 `v2.0.0-rc.1`）均随附以下独立可验证制品，**严禁包含 `.env` 密钥、`node_modules`、本地 `test-results` 或测试账号密码**：

| 制品类别 | 文件示例 | 用途 |
| :--- | :--- | :--- |
| 洁净源码发布包 | `hellopit-v2.0.0-rc.1-src.tar.gz` | 可独立安装构建的完整源码、迁移文件与文档（经 `git archive` 生成） |
| Docker 生产镜像包 | `hellopit-v2.0.0-rc.1-image.tar.gz` + Digest | 已预编译 Next.js Standalone、Worker、Updater 与迁移 CLI 的离线镜像 |
| Compose 与配置模板 | `docker-compose.yml`、`.env.example` | 生产隔离四容器编排模板与环境变量参考 |
| 数据库迁移集 | `drizzle/*.sql` + `drizzle/meta/` | V1 到 V2 全量及增量迁移脚本 |
| 签名更新清单 | `manifest-v2.0.0-rc.1.json` | 含 Ed25519 数字签名与 SHA-256 的更新中心元数据 |
| SBOM 软件物料清单 | `hellopit-v2.0.0-rc.1-sbom.cdx.json` | 完整运行时与构建依赖组件追踪清单（CycloneDX 格式） |
| 完整性校验文件 | `SHA256SUMS` | 对全部发布压缩包与配置文件计算 SHA-256 |
| 变更记录与发布说明 | `CHANGELOG.md`、`RELEASE-NOTES.md` | 新特性、安全修复、兼容边界与升级必读说明 |

---

## 3. 版本支持周期与安全响应策略

- **常规支持**：当前最新 `2.x` Minor 版本分支获得全部功能缺陷修复与安全补丁支持。
- **高危安全修复**：CVSS >= 7.0 漏洞将在安全公告与 `manifest.securitySeverity` 中标记 `high` / `critical`，支持通过在线更新中心在最小停机时间内滚动升级修复。
- **禁止操作纪律**：发布正式 Tag（如 `v2.0.0`）与公开 GitHub Release 必须等待 RC 全维度验收报告获产品负责人正式批准及 `main` 合并完成之后执行，禁止提前越权打正式稳定 Tag。
