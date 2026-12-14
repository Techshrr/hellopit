# HelloPit — 克制秩序感与现代互动兼备的技术社区与轻量交易市场

> **当前版本**：`2.0.0-rc.1`（基于 Next.js App Router Standalone + TypeScript + PostgreSQL 17 + Drizzle ORM + Redis 7 + BullMQ）
> **架构形态**：Modular Monolith（12 模块边界受 ESLint DAG 强制守卫）+ 同镜像多进程（`web`、`worker`、`updater`）+ Docker 自托管。

---

## 1. 核心特性与运行原理

- **高质量线性社区讨论（V1）**：Tab/Node 编排、12 位 Base36 永久公开 ID、10 分钟限时编辑/撤回、追加式 `Append`、GFM Markdown（XSS/危险协议拦截）+ 隔离子域 S3 图片重编码存储、SSE + Redis Outbox 实时不打断提示、Bookmark / Watch / Ignore、Credit Ledger、TL0–TL7 八级信任体系与不可篡改 `Moderation Log`。
- **全球化、个人/企业商家与轻量交易生态（V2）**：
  - `zh-CN` 默认语言与唯一缺失回退（支持切换 `en`），支持用户 IANA 时区与本地化格式；
  - 8 份不可变法律文档 + 重大版本重签拦截、ISO 3166-1 地区准入开关（Jurisdiction Feature Gate）、标准化隐私请求（脱敏导出与账号注销合法闭合）；
  - 个人商家严格 1:1 自然人多版本 HMAC 去重 + 企业商家 Owner / Trade Manager / Editor 三层最小权限；
  - **正交双轨准入**：`TL3+` 社区成员 或 通过资质核验的 `Verified Merchant`（即使账号 `TL0`）均可发布 Trade Topic，商家认证绝不自动提升社区 TL；
  - 独立 `Trade Intent` 意向与 `Trade Transaction` 五态生命周期（无站内资金托管与仲裁）、按单笔授权的受控联系方式交换与终态隐蔽、交易异常举报与双盲双向评价（`Merchant Reputation`）。
- **独立系统运维与在线更新中心（RC 新增）**：
  - 安装后通过一次性引导凭证创建首位本地 `Super Admin`，管理员使用本地用户名登录 `/admin` 后再配置中央邮箱域名白名单（始终保持 `EMPTY_ALLOWLIST -> DENY` 保护普通账户无旁路）；
  - 进程隔离的在线更新中心：Worker 每 12 小时被动/主动 Pull 检查官方 Ed25519 签名更新清单，Web 仅做校验预检与工单入队，独立隔离特权 `hellopit-updater` 进程执行真实数据库备份、SHA-256 校验、维护模式、Expand-Contract 迁移与失败自动回滚。

---

## 2. 系统环境要求

| 组件 | 最低 / 推荐要求 | 说明 |
| :--- | :--- | :--- |
| Docker & Compose | Docker Engine 24+ & Compose v2 | 生产推荐使用多阶段构建镜像 `hellopit:<version>` |
| PostgreSQL | **PostgreSQL 17+** | 两阶段咨询锁迁移、部分唯一索引、全文索引 |
| Redis | **Redis 7+**（开启 `--appendonly yes`） | 状态会话缓存、限流、SSE Pub/Sub、BullMQ 队列 |
| Node.js / pnpm（仅源码构建/开发） | Node.js `24+`、`pnpm 10.7.1` | 容器运行镜像基于 `node:24-alpine` |
| 内存 / 磁盘 | 建议 >= 2 GB RAM、>= 10 GB 可用磁盘 | 更新前置检查默认校验磁盘可用空间 >= `UPDATE_MIN_DISK_FREE_MB`（默认 512 MB） |

---

## 3. 全新安装与初始化三步流程（Production）

> ⚠️ 邮箱域名白名单**不再要求**在安装前通过 CLI 预置；系统采用「安装后由首位管理员登录后台配置」的安全引导流程。

1. **准备环境文件并构建启动基础容器**：
   ```bash
   cp .env.example .env
   # 编辑 .env，务必替换 DATABASE_URL、REDIS_URL、MERCHANT_IDENTITY_HMAC_KEY_V1 与 MERCHANT_EVIDENCE_ENCRYPTION_KEY 等强密钥
   docker compose up -d --build
   ```
   `web` 与 `worker` 会自动抢占 PostgreSQL Advisory Lock（`88420191`）串行完成两阶段迁移（Stage A + Stage B）。此时访问 `/api/health` 返回 `allowlistConfigured: false`（`empty_default_deny`）。

2. **签发一次性初始化凭证并创建首位 Super Admin**：
   ```bash
   docker compose exec web node dist/init-setup-token.cjs --actor "ops-init" --ttl-minutes 60
   ```
   浏览器访问 `https://<your-domain>/setup`，粘贴控制台输出的一次性 Setup Token、设置管理员用户名（3–20 位 ASCII 字符）及密码（>= 10 位）。提交后一次性凭证立即作废。

3. **管理员登录后台配置中央邮箱域名白名单与运营策略**：
   - 在 `/login` 使用刚刚创建的管理员用户名和密码登录，进入 `/admin`；
   - 在顶部完成「密码重验证（Reauthenticate）」；
   - 在 `#admin-email-allowlist` 添加首个允许注册与收发的邮箱域名（支持批量输入与搜索过滤）；
   - 接着在 `/admin` 配置首批开放国家/地区（`jurisdiction_policies`）及发布 8 份经法务审定的法律文档 `v1` 版本；系统更新配置与版本检测入口位于 `/admin/updates`。

---

## 4. 完整系统程序与开发文档索引

### 4.1 安装、运维与管理手册（18 项运维主题全覆盖）
| 文档 | 覆盖核心主题 |
| :--- | :--- |
| [V2-DEPLOYMENT-AND-RUNBOOK.md](docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md) | 架构原理、四进程运行拓扑、全新安装、管理员失联恢复、HTTPS/安全加固、密钥轮换、备份与全量灾难恢复、日志监控与排障 |
| [ENV-AND-CONFIG-REFERENCE.md](docs/ops/ENV-AND-CONFIG-REFERENCE.md) | 全部环境变量与 `system_configs` 参考手册（默认值、数据类型、必填要求与安全边界） |
| [ADMIN-OPERATIONS-GUIDE.md](docs/ops/ADMIN-OPERATIONS-GUIDE.md) | 管理后台全功能操作手册（首位管理员初始化、邮箱域名白名单管理、SMTP 与 S3 配置、地区与法律发布、商家/隐私/审计） |
| [ONLINE-UPDATE-SYSTEM.md](docs/ops/ONLINE-UPDATE-SYSTEM.md) | 在线更新中心架构、Ed25519 签名与更新协议规范、14 步受控在线升级、手动升级、隔离执行器与 12 类故障回滚 |
| [RELEASE-AND-LIFECYCLE.md](docs/ops/RELEASE-AND-LIFECYCLE.md) | 版本命名规范、Stable/Preview 发布通道、正式发布源码包/Docker 镜像打包、SBOM 与校验文件、维护周期与更新日志 |

### 4.2 领域基线、架构决策（ADR）与合规规范
- **核心术语与规则基线**：[AGENTS.md](AGENTS.md) · [GLOSSARY.md](GLOSSARY.md)
- **V1 冻结架构文档**：[v1-architecture-and-domain.md](docs/design/v1-architecture-and-domain.md) · [ADR-0001 ~ ADR-0007](docs/adr/)
- **V2 架构决策（ADR）**：[ADR-0008](docs/adr/0008-globalization-zh-cn-default-and-jurisdiction-gates.md) – [ADR-0015](docs/adr/0015-v2-modular-boundaries-and-v1-api-compatibility.md)
- **V2 产品与合规规格**：[PRD.md](docs/product/v2/PRD.md) · [DOMAIN-MODEL.md](docs/product/v2/DOMAIN-MODEL.md) · [API-AND-PERMISSIONS.md](docs/product/v2/API-AND-PERMISSIONS.md) · [EMAIL-DOMAIN-ALLOWLIST.md](docs/product/v2/EMAIL-DOMAIN-ALLOWLIST.md) · [EMAIL-TEMPLATE-CATALOG.md](docs/product/v2/EMAIL-TEMPLATE-CATALOG.md) · [DEPLOYMENT-CONFIGURATION.md](docs/product/v2/DEPLOYMENT-CONFIGURATION.md)
- **V2 与 RC 工程验收文档**：[FINAL-ENGINEERING-ACCEPTANCE-REPORT.md](docs/product/v2/FINAL-ENGINEERING-ACCEPTANCE-REPORT.md) · [docs/rc/v2.0.0-rc.1/](docs/rc/v2.0.0-rc.1/)

---

## 5. 常用开发与验证命令（已核实 `package.json`）

```bash
pnpm i18n:check          # 校验 zh-CN 基础词条与 en 回退完整性
pnpm typecheck           # TypeScript 静态类型检查 (tsc --noEmit)
pnpm lint                # ESLint 与 12 模块 DAG 边界检查
pnpm build               # Next.js Standalone 生产构建
pnpm test                # 运行全量 Vitest 单元/集成/真实 HTTP 测试
pnpm test:e2e            # 运行 Playwright 真实浏览器端到端回归
pnpm db:migrate          # 手动执行两阶段 PostgreSQL 迁移
pnpm db:init-setup-token # 签发一次性首位 Super Admin 初始化凭证
```
