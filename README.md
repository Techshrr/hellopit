# HelloPit — 克制秩序感与现代实时交互兼备的技术社区与轻量交易市场

> **当前版本**：`2.0.0-rc.1`（基于 Next.js App Router 16.5 Standalone + React 19 + TypeScript + PostgreSQL 17 + Drizzle ORM + Redis 7 + BullMQ）
> **架构形态**：Modular Monolith（12 业务模块边界受 ESLint DAG 强制守卫）+ 同镜像多进程（`web`、`worker`、`updater`）+ Docker 自托管。

---

## 1. 核心特性与架构总览

- **现代极客讨论体验（V1 基线 + Design System 2.0）**：
  - 独立产品信息结构：**分类 → 版块 → 帖子 → 回复**，永久 12 位 Base36 公开标识、10 分钟限时编辑/撤回、不可变时间戳补充说明、软删除占位保留楼层序号；
  - 完整 GFM Markdown 渲染（严格 XSS 与危险协议拦截、代码块高亮）、PNG/JPEG/WebP 经 `sharp` 重编码去 EXIF 传 S3 隔离子域存储、收藏 / 关注 / 忽略、点赞、每日签到、积分明细、TL0–TL7 八级信任体系与不可篡改审计日志；
  - **多置顶聚合轮播（`PinnedTopicCarousel`）**：首页仅聚合全站置顶、版块页按全站优先+权重降序聚合全站及当前版块置顶，普通信息流严格去重，支持 0/1/多条动态单行垂直轮播、暂停/切换与展开全部弹窗；
  - **全站无刷新实时更新（SSE + Redis Pub/Sub）**：匿名及登录态分别接入公开社区流与隔离私有流（`Last-Event-ID` 环形缓冲补发、同源多组件复用单连接），支持新帖/新回复克制提示（不打断阅读且绝不清空回复草稿）、点赞/回复数原位更新、置顶动态即时联动、交易进度/完成状态秒级同步及会话吊销即时断流。
- **独立网站品牌配置与九分组后台管理**：
  - 管理员可在管理后台在线配置并持久化网站基础信息（名称、副标题、简介、联系邮箱、页脚声明、SEO 标题模板/关键词/描述）及上传或恢复五类品牌图片（浅色/深色标志、Favicon、邮件标志、分享封面图），实时生效于全站页面与系统邮件且无需重新构建部署；
  - 清晰九分组后台导航：运营概览、会员管理、社区治理（含置顶聚合管理）、商家管理、交易治理、法律与合规、系统设置、安全审计、在线升级。
- **个人/企业商家与轻量交易系统（V2）**：
  - **语言策略**：V2 首发阶段全站用户与管理员界面**统一采用纯正简体中文**（移除界面语言切换器），底层保留时区（UTC 存储、按查看者 IANA 时区渲染）、ISO 3166-1 地区准入开关与多币种高精度展示基础设施；
  - **合规与邮箱防线**：8 份不可变法律文档 + 注册统一单勾选框同意 + 重大修订重签门禁、全站中央邮箱域名白名单（`EMPTY_ALLOWLIST -> DENY`）、62 套集中式邮件模板与 RFC 8058 一键免登退订、双轨隐私权利导出与账号注销；
  - **商家与轻量交易生命周期**：个人商家严格 1:1 自然人多版本 HMAC 去重、企业商家（所有者/交易管理员/资料编辑）三层最小权限、双轨发布准入、独立交易意向与五态交易记录（无站内资金托管及仲裁）、按单笔授权联系方式披露、追加式进度与双盲评价。
- **进程隔离安装与在线更新系统**：
  - 首次安装经 `/setup`（一次性 CLI 引导口令）创建超级管理员并立即永久锁定；普通会员与管理员登录入口分离（`/login` vs `/admin/login`）；
  - 独立特权守护进程 `hellopit-updater`（`dist/updater.cjs`）协同 `/admin/updates`，实现零遥测 Pull 更新检查、Ed25519 数字签名校验、Expand-Contract 两阶段零停机迁移（`0000`–`0035`）、全库备份与失败自动回滚。

---

## 2. 系统环境要求与快速安装

| 组件 | 最低 / 推荐要求 | 说明 |
| :--- | :--- | :--- |
| Docker & Compose | Docker Engine 24+ & Compose v2 | 使用仓库 `Dockerfile` 与 `docker-compose.yml` |
| PostgreSQL | **PostgreSQL 17+** | 咨询锁两阶段迁移、部分唯一索引、GIN 全文索引 |
| Redis | **Redis 7+**（`--appendonly yes`） | 会话缓存、限流、BullMQ 队列、SSE Pub/Sub 与环形回放 |
| Node.js / pnpm | Node.js `24+`、`pnpm 10.7.1` | 源码开发、构建与测试 |

### 全新部署三步指引
1. **配置环境并启动服务**：复制 `.env.example` 为 `.env`，替换全部高敏感生产密钥与适配器凭据后运行 `docker compose up -d --build`，`web` 与 `worker` 将通过 PostgreSQL Advisory Lock 安全完成两阶段迁移。
2. **创建首位超级管理员**：在宿主机执行 `docker compose exec web node dist/init-setup-token.cjs --actor "ops-init" --ttl-minutes 60`，浏览器打开 `/setup` 输入一次口令与管理员凭据完成创建（完成后 `/setup` 永久关闭）。
3. **登录后台完成基础准入配置**：访问 `/admin/login` 登录后台 `/admin`，在「系统设置」完成密码重验证后配置中央邮箱域名白名单、网站基础设置、首发开放地区与 8 份法定文档初始版本；更新管理入口为 `/admin/updates`。

---

## 3. 完整官方简体中文文档导航

| 文档 | 内容说明 |
| :--- | :--- |
| [产品语言规范](docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md) | 「分类 → 版块 → 帖子 → 回复」独立中文语言体系与零裸枚举约定 |
| [Design System 2.0](docs/design-system/DESIGN-SYSTEM-2.0.md) | 色彩变量、排版规范、Radix 组件分层、九分组后台架构与 ESLint 边界 |
| [排版与表单规范](docs/design-system/TYPOGRAPHY-AND-FORMS.md) · [置顶轮播规范](docs/design-system/PINNED-CAROUSEL.md) | 表单层级、密码切换、单选框协议规范与多置顶聚合轮播行为规范 |
| [实时更新架构与运维](docs/design/REALTIME-ARCHITECTURE-AND-OPS.md) | SSE 公开/私有流隔离、Redis 环形补发、共享连接池与反代调优建议 |
| [会员与商家使用指南](docs/guides/USER-AND-MERCHANT-GUIDE.md) | 讨论交互、交易流程、个人/企业商家权限与隐私/退订指南 |
| [管理后台操作指南](docs/guides/ADMIN-OPERATIONS-GUIDE.md) · [完整管理手册](docs/ops/ADMIN-OPERATIONS-GUIDE.md) | `/admin/login`、九分组日常运营、置顶管理、品牌设置与白名单维护 |
| [部署与环境规范](docs/ops/DEPLOYMENT-AND-ENVIRONMENT.md) · [生产 Runbook](docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md) · [环境变量手册](docs/ops/ENV-AND-CONFIG-REFERENCE.md) | 四进程容器编排、持久化卷、KMS 密钥轮换、备份与故障排查 |
| [邮箱白名单与模板说明](docs/ops/EMAIL-ALLOWLIST-AND-TEMPLATES.md) | Default Deny 规则、IDNA 标准化、62 套模板及 RFC 8058 一键退订 |
| [法律、隐私、备份与升级安全](docs/ops/LEGAL-PRIVACY-BACKUP-UPGRADE-SECURITY.md) | 8 项法律文档、地区准入、注销墓碑与 Ed25519 在线升级隔离机制 |
| [在线更新系统协议](docs/ops/ONLINE-UPDATE-SYSTEM.md) · [发布生命周期](docs/ops/RELEASE-AND-LIFECYCLE.md) | 14 步在线升级、Expand-Contract 回滚演练、SBOM 与版本支持 |
| [开发、模块边界与迁移指南](docs/dev/API-MIGRATIONS-AND-DEV-GUIDE.md) | 12 模块 DAG、两阶段迁移流程、接口目录与分层测试命令 |
| [GLOSSARY.md](GLOSSARY.md) · [AGENTS.md](AGENTS.md) · [docs/adr/](docs/adr/) | 内部冻结领域词表、Agent 开发约束与 ADR-0001 至 ADR-0015 |

---

## 4. 常用开发与全量测试命令

```bash
pnpm i18n:check           # 校验 zh-CN 基础词条完整性
pnpm typecheck            # TypeScript 严格静态类型检查
pnpm lint                 # ESLint（12 模块 DAG + UI 原语边界 + React Compiler）
pnpm build                # 构建 Next.js Standalone 与 dist/*.cjs 运维产物
pnpm test                 # 全量 Vitest（单元 + 真实 PG/Redis 集成 + 真实 Next HTTP）
pnpm exec playwright test # 全量 Playwright 真实浏览器端到端回归（含双会话实时测试）
pnpm db:migrate           # 运行两阶段数据库迁移 (Stage A + Stage B)
```
