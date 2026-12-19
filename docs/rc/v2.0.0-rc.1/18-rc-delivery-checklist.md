# HelloPit V2.0.0-rc.1 — 正式发布候选交付清单（Release Candidate Delivery Checklist）

- **交付版本标识**：`v2.0.0-rc.1`
- **交付分支**：`rc/v2.0.0-rc.1`（承接工程验收基线 `120e775`、评审整改基线 `066d78e`、产品体验精修 `751711e` 及最终发布前工程收尾）
- **当前状态**：`READY FOR FRESH STAGING INSTALL & CONFIGURATION GATES`（**全部工程收尾项已闭环，全量 Vitest 103/103（209/209）与 Playwright 19/19 一次性绿灯，Firefox 162 与双会话实时 SSE 全通过，本地 Staging 备份 7/7 已归档至授权 R2 `final-archive/hellopit-staging-20261217/` 并回读 SHA-256 校验 `MATCH`，已修复 `dist/init-setup-token.cjs` / `bootstrap-allowlist.cjs` 的 `--external:sharp` 打包缺陷；8 份法律政策保持 `0.9.0-draft` 草案待主体确认与执业律师终审；严禁合并 `main`，未打正式 Git Tag/Release，未部署生产环境，等待新独立授权测试服务器开展正式安装包实机验收**）

---

## 一、交付文档与验收资产索引

| 类别 | 文件路径 | 说明 |
| :--- | :--- | :--- |
| 正式发布前最终工程收尾报告 | [21-final-pre-release-engineering-closure-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/21-final-pre-release-engineering-closure-report.md) | 覆盖 12 项工程收尾闭环、`v2-t04` 时钟修复、Firefox 162 兼容性、双会话实时 SSE、0037 头像升级/备份恢复、R2 7/7 归档、打包缺陷修复与全量冻结回归证据 |
| 最终体验精修与发布前综合验收报告 | [20-v2-final-polish-and-pre-release-acceptance-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/20-v2-final-polish-and-pre-release-acceptance-report.md) | 覆盖 4 阶段体验精修、头像闭环（迁移 `0037`）、精确到分钟 `<RelativeTime>`、`/ruling` 与防灌水复核、双视角审查整改（A `43/50` / B `36/50`）及 39 张实拍核验 |
| 全量实机审计报告 | [17-staging-full-acceptance-audit-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/17-staging-full-acceptance-audit-report.md) | 覆盖本地门禁、安全响应头、Google/GitHub OAuth 与 Turnstile 真人交互、64 邮件模板 + Gmail SMTP 实发、5 维灾难恢复演练与后置 Impeccable 复测记录 |
| 设计质量审查与整改报告 | [19-impeccable-critique-and-remediation-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/19-impeccable-critique-and-remediation-report.md) | 双视角 `/impeccable critique` 独立评审结论、Nielsen 10 项评分、P0–P3 清单及整改前后对比 |
| 中文产品语言规范 V3.0 | [PRODUCT-LANGUAGE-GUIDELINES.md](file:///D:/Project/www.hellopit.com/docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md) | 面向中国用户习惯的全站中文语调、领域词汇表、去工程腔规范与邮件/法律文案要求 |
| 法律待确认事项清单 | [LEGAL-CONFIRMATION-CHECKLIST.md](file:///D:/Project/www.hellopit.com/docs/legal/LEGAL-CONFIRMATION-CHECKLIST.md) | 8 份法律政策草案中标注的 14 项待运营主体/法务确认要素清单（L-01 至 L-14） |
| 设计系统 2.0 规范 | [DESIGN-SYSTEM-2.0.md](file:///D:/Project/www.hellopit.com/docs/design-system/DESIGN-SYSTEM-2.0.md) | HelloPit 独立品牌视觉体系「纯净中性灰白 × 极简炭黑 + 克制交互蓝」、6 套布局壳层、字阶与无障碍规范 |
| 核心运维运行手册 | [V2-DEPLOYMENT-AND-RUNBOOK.md](file:///D:/Project/www.hellopit.com/docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md) | 两阶段迁移、双进程 Docker 架构、初始化顺序、HelloPit 独立 R2 三桶隔离规范与反代 SSE/安全头配置 |
| 部署与环境变量规范 | [DEPLOYMENT-AND-ENVIRONMENT.md](file:///D:/Project/www.hellopit.com/docs/ops/DEPLOYMENT-AND-ENVIRONMENT.md) | 容器编排、卷隔离、Caddy 生产反代模板与宿主机 Updater 说明 |
| 环境变量模板 | [.env.example](file:///D:/Project/www.hellopit.com/.env.example) | 全量环境变量样例（含 Google OAuth、Turnstile、独立 R2 与安全默认值提示） |
| 上线配置门禁说明 | [DEPLOYMENT-CONFIGURATION.md](file:///D:/Project/www.hellopit.com/docs/product/v2/DEPLOYMENT-CONFIGURATION.md) | 官方环境门禁与部署前核查矩阵 |
| 认证架构决策记录 | [0007-stateful-sessions-and-mandatory-email-verification.md](file:///D:/Project/www.hellopit.com/docs/adr/0007-stateful-sessions-and-mandatory-email-verification.md) | 有状态会话、双轨 OAuth（GitHub + Google OIDC）与强制邮箱验证基线 |

---

## 二、验收矩阵与实测指标汇总

| 验证维度 | 实测覆盖情况 | 结果 |
| :--- | :--- | :--- |
| 静态校验与构建 | `docker compose config --quiet`、`pnpm i18n:check`、`pnpm typecheck`、`pnpm lint`、`pnpm build` | 全部通过（0 错误，0 警告） |
| 单元 / 集成 / HTTP 全量测试 | `pnpm test:unit`（**20/20 文件、73/73 用例**）+ `pnpm test`（真实隔离 PostgreSQL 17 + Redis 7） | **一次性全部通过：103/103 文件、209/209 用例（0 失败、0 重跑，519.31s）** |
| 端到端浏览器回归 | `pnpm exec playwright test`（双主题、390px/1440px、OAuth 同意、置顶轮播、实时通知、后台标题断言更新） | **19/19 用例通过**（1.3m） |
| 新增核心闭环（`0037` 迁移） | 账号头像上传/替换/删除/默认回退（`0037_account_avatar.sql`）、旧版 `0000`–`0036` 升级兼容、`pg_dump`/`pg_restore` WebP 字节级一致、精确到分钟 `<RelativeTime>`、`/ruling` 公示、词级防灌水、局部 `<Suspense>` 骨架屏 | 已实测通过（Beans 保持 `Proposed` RFC 未实施） |
| 实拍截图与多浏览器复核 | 39 张全站实拍 + 双视角修复 8 张补拍 + 4 张 Firefox 162/SSE 横幅补拍 | `themeMismatches: 0`、`overflowCount: 0`；**Chromium / WebKit / Firefox 162（8/8 路由）均通过**；12 个正常路由零非预期 404 |
| 双会话实时 SSE 验证 | 2 个独立 BrowserContext 实测新帖提醒、滚动保持、点击加载排序、断线 2 次自动重连与回复草稿保护 | 全部实测通过（`有 1 篇新帖子`） |
| 发布打包与全生命周期 | 修复 `Dockerfile` `--external:sharp` 与惰性 `import("sharp")`；实测 `dist/*.cjs` 迁移→初始化→重验证→白名单→Ed25519 验签；新增 `.gitattributes` 与 CI `docker-build-audit` | 本地全生命周期已通过；Docker 镜像实构建交由远程 CI `docker-build-audit` 作业验证 |
| Staging 备份与 R2 归档 | `D:\Backups\hellopit-staging-20261217\` 上传至授权 R2 `final-archive/hellopit-staging-20261217/` 并回读校验 | **7/7 文件 SHA-256 `MATCH`**（`sensitive-local-only/` 严格排除） |
| 全局安全响应头 | `next.config.ts` + Caddy HSTS 核验（`/`、`/login`、`/register`、`/api/health` 无重复头、无 `X-Powered-By`） | 已实测通过 |
| Google OIDC & GitHub OAuth | `/start` 302 PKCE+Nonce 跳转核验 + 浏览器真人授权回调落库（`huohailei` 双绑定 `oauth_identities`） | 已实测通过 |
| Cloudflare Turnstile 真人校验 | `TURNSTILE_MODE=cloudflare` 后端 `400 TURNSTILE_FAILED` 真实拒绝 + 前端真组件加载 + 浏览器真人通过注册 | 已实测通过 |
| 64 邮件模板与真实 SMTP | 64 唯一模板 × 2 语种（128 次渲染）全通过 + `/legal/*` 死链修复 + `zh-CN` 英文枚举防回归单测 + Gmail SMTP 抽样实发 + RFC 8058 退订 | 已实测通过 |
| 5 维灾难恢复演练 | PG 独立 R2 备份恢复（SHA-256 一致、8 表全匹配）、`purge_tombstones` 回放、Redis `FLUSHALL` 自愈、R2 公开/AES-256-GCM 敏件/品牌核查、`docker compose down` 冷重建 | 全部 5 维实测通过 |
| 视觉设计与无障碍质量 | `/impeccable critique` 双视角审查（视角 A `41/50`，视角 B `44/50`，P0/P1 清零）；纯净中性极简视觉 + 6 套独立布局壳层；Impeccable Detector 桌面 `29→1`、移动 `23→2`（对比度/字阶/侧签误报清零）；20 页实机零横向溢出 | **已整改并实测验证** |
| 简体中文唯一产品语言 | 全站 UI、`labels.ts`、`TradeIntents`/`TransactionDetail`/`Moderation`/`Admin` 审计日志摘要及 64 封邮件完成中文自然化整改（含 `pending_verification` 补全） | 已整改并通过单测 |
| 8 份法律政策正文与阅读器 | 已交付 8 份完整中文政策草案（`0.9.0-draft`，无虚构主体/管辖），升级 `/legal` 分类导航与三栏阅读器；**尚未经执业律师终审及正式定稿** | **草案已完成，待法务终审** |
| 社区核心链路与在线更新 | `/setup` 初始化、双轨 SSE 无损草稿、`session.revoked`、TL0 商家交易闭环、`updater.cjs` 演练 | 已实测通过 |

---

## 三、生产环境上线前强配置门禁清单（Configuration Gates）

以下各项在正式合并 `main` 并部署生产环境前必须由运维/负责人确认就绪：

- [ ] **密钥与口令硬化**：替换 `POSTGRES_PASSWORD`、`MERCHANT_IDENTITY_HMAC_KEY_V1`、`MERCHANT_EVIDENCE_ENCRYPTION_KEY` 为高熵随机生产密钥，确保 `/api/health` 返回 `secretsHardened: true`。
- [ ] **人机校验生产凭证**：配置独立生产 Cloudflare Turnstile `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`，保持 `TURNSTILE_MODE=cloudflare`。
- [ ] **外部 OAuth 与邮件传输**：配置生产域名回调对应的 GitHub OAuth 与 Google OAuth 2.0/OIDC 生产凭据；配置生产 SMTP 或 HTTP 邮件服务（注意 `MAIL_FROM="..."` 引号格式）并在初始化后配置中央邮箱域名白名单。
- [ ] **HelloPit 独立 R2 三桶物理隔离**：配置生产专属 `S3_BUCKET=hellopit-media`（配合独立 CDN Origin `MEDIA_PUBLIC_BASE_URL`）、独立私有敏件桶 `MERCHANT_EVIDENCE_S3_BUCKET=hellopit-private-evidence` 与独立账号灾备桶 `hellopit-backups`（严禁复用 Staging 临时借用桶），并开启自动化定时备份。
- [ ] **反向代理 SSE 与安全头**：在生产 Caddy/Nginx 中配置 `flush_interval -1`（禁缓冲）并下发 `Strict-Transport-Security` 与兜底安全响应头。
- [ ] **官方在线更新签名公钥与 `updater` 服务**：保持正式发布 Ed25519 私钥离线冷存储，仅在 `.env` 配置官方只读 `UPDATE_TRUSTED_PUBLIC_KEY_PEM` 与 `UPDATE_MANIFEST_URL`，宿主机通过 `systemd` 运行 `dist/updater.cjs`。
- [ ] **法律主体确认、执业律师审核与正式版本发布（阻塞生产上线）**：当前随版本交付的 8 份法律政策均为完整中文草案（`0.9.0-draft`），正式投入生产运营前，**必须**逐项填妥 [LEGAL-CONFIRMATION-CHECKLIST.md](file:///D:/Project/www.hellopit.com/docs/legal/LEGAL-CONFIRMATION-CHECKLIST.md) 所列全部 14 项待确认运营主体、联系方式、保存期限、适用法律与管辖条款（L-01 至 L-14），交由适用司法辖区执业律师审核定稿，随后在 `/admin?section=compliance` 发布正式 `1.0.0` 及以上版本并配置适用 `jurisdiction_policies`。
- [x] **Staging 非敏感备份异地归档**：本地 `D:\Backups\hellopit-staging-20261217\` 7 个非敏感文件已上传至授权 R2 `final-archive/hellopit-staging-20261217/` 并逐一回读核验 SHA-256 `7/7 MATCH`（`sensitive-local-only/` 严格排除）。
- [ ] **临时授权服务器资源回收与凭据轮换**：销毁或回收临时云主机 `104.156.252.253`，并轮换 Staging 测试期间使用过的外部凭据与授权令牌。
- [ ] **新独立授权测试服务器正式安装包验收**：等待提供新测试服务器后，执行正式安装包全新安装、升级、全功能实机测试与最终发布验收。
- [ ] **正式品牌资产后台配置**：正式 Logo、Favicon 与品牌主色尚未确定，上线后通过管理后台品牌设置上传配置。

---

## 四、当前分支保护与交付冻结声明

- 本分支 `rc/v2.0.0-rc.1` 仅包含经过上述全量验证的代码与脱敏审计交付文档。
- **严禁且尚未执行**：合并至 `main`、创建正式 Git Tag / GitHub Release、部署生产服务器。
- 待收到明确发布批准后，再按标准发布流程合并 `main` 并签发正式版本标签。
