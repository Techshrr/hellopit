# HelloPit V2.0.0-rc.1 — 正式发布候选交付清单（Release Candidate Delivery Checklist）

- **交付版本标识**：`v2.0.0-rc.1`
- **交付分支**：`rc/v2.0.0-rc.1`（承接基线 `cbb8903` → `c05e0f8` 及后续简体中文唯一产品语言收口整改）
- **当前状态**：`READY WITH CONFIGURATION GATES`（**已通过本地全量隔离测试、Staging 5 维灾难恢复演练、真人 Google/GitHub OAuth 与 Turnstile 交互验收；严禁合并 `main`，未打正式 Git Tag/Release，未部署生产环境**）

---

## 一、交付文档与验收资产索引

| 类别 | 文件路径 | 说明 |
| :--- | :--- | :--- |
| 全量实机审计报告 | [17-staging-full-acceptance-audit-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/17-staging-full-acceptance-audit-report.md) | 覆盖本地门禁、安全响应头、Google/GitHub OAuth 与 Turnstile 真人交互、64 邮件模板 + Gmail SMTP 实发、5 维灾难恢复演练与简体中文收口实测记录 |
| 核心运维运行手册 | [V2-DEPLOYMENT-AND-RUNBOOK.md](file:///D:/Project/www.hellopit.com/docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md) | 两阶段迁移、双进程 Docker 架构、初始化顺序、HelloPit 独立 R2 三桶隔离规范与反代 SSE/安全头配置 |
| 部署与环境变量规范 | [DEPLOYMENT-AND-ENVIRONMENT.md](file:///D:/Project/www.hellopit.com/docs/ops/DEPLOYMENT-AND-ENVIRONMENT.md) | 容器编排、卷隔离、Caddy 生产反代模板与宿主机 Updater 说明 |
| 环境变量模板 | [.env.example](file:///D:/Project/www.hellopit.com/.env.example) | 全量环境变量样例（含 Google OAuth、Turnstile、独立 R2 与安全默认值提示） |
| 上线配置门禁说明 | [DEPLOYMENT-CONFIGURATION.md](file:///D:/Project/www.hellopit.com/docs/product/v2/DEPLOYMENT-CONFIGURATION.md) | 官方环境门禁与部署前核查矩阵 |
| 认证架构决策记录 | [0007-stateful-sessions-and-mandatory-email-verification.md](file:///D:/Project/www.hellopit.com/docs/adr/0007-stateful-sessions-and-mandatory-email-verification.md) | 有状态会话、双轨 OAuth（GitHub + Google OIDC）与强制邮箱验证基线 |

---

## 二、验收矩阵与实测指标汇总

| 验证维度 | 实测覆盖情况 | 结果 |
| :--- | :--- | :--- |
| 静态校验与构建 | `pnpm i18n:check`、`pnpm typecheck`、`pnpm lint`、`pnpm build` | 全部通过（0 错误） |
| 单元 / 集成 / HTTP 全量测试 | `pnpm test`（真实隔离 PostgreSQL 17 + Redis 7） | **97/97 文件、192/192 用例通过**（0 失败/0 跳过） |
| 端到端浏览器回归 | `pnpm exec playwright test`（双主题、390px/1440px、OAuth 同意、置顶轮播、实时通知） | **19/19 用例通过**（0 失败/0 跳过） |
| 全局安全响应头 | `next.config.ts` + Caddy HSTS 核验（`/`、`/login`、`/register`、`/api/health` 无重复头、无 `X-Powered-By`） | 已实测通过 |
| Google OIDC & GitHub OAuth | `/start` 302 PKCE+Nonce 跳转核验 + 浏览器真人授权回调落库（`huohailei` 双绑定 `oauth_identities`） | 已实测通过 |
| Cloudflare Turnstile 真人校验 | `TURNSTILE_MODE=cloudflare` 后端 `400 TURNSTILE_FAILED` 真实拒绝 + 前端真组件加载 + 浏览器真人通过注册 | 已实测通过 |
| 64 邮件模板与真实 SMTP | 64 唯一模板 × 2 语种（128 次渲染）全通过 + Gmail SMTP 抽样实发 `accepted: true` + RFC 8058 退订 | 已实测通过 |
| 5 维灾难恢复演练 | PG 独立 R2 备份恢复（SHA-256 一致、8 表全匹配）、`purge_tombstones` 回放、Redis `FLUSHALL` 自愈、R2 公开/AES-256-GCM 敏件/品牌核查、`docker compose down` 冷重建 | 全部 5 维实测通过 |
| 简体中文唯一产品语言 | 修复积分流水（`daily_checkin`/`checkin`）、举报、交易声明、更新日志及管理端等全部原始枚举暴露点 | 已整改并通过单测 |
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
- [ ] **法律与地区策略启用**：经由 `/admin` 审核并配置适用司法辖区的 `jurisdiction_policies` 与正式法律文档版本。
- [ ] **临时授权服务器资源回收与凭据轮换**：验收完成后销毁或回收临时云主机 `104.156.252.253`，并轮换 Staging 测试期间使用过的外部凭据与授权令牌。

---

## 四、当前分支保护与交付冻结声明

- 本分支 `rc/v2.0.0-rc.1` 仅包含经过上述全量验证的代码与脱敏审计交付文档。
- **严禁且尚未执行**：合并至 `main`、创建正式 Git Tag / GitHub Release、部署生产服务器。
- 待收到明确发布批准后，再按标准发布流程合并 `main` 并签发正式版本标签。
