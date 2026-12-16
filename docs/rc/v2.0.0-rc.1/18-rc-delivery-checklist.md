# HelloPit V2.0.0-rc.1 — 正式发布候选交付清单（Release Candidate Delivery Checklist）

- **交付版本标识**：`v2.0.0-rc.1`
- **交付分支**：`rc/v2.0.0-rc.1`（基于已验证代码基线 Commit `cbb8903280541f37131bef91b442493073952377`）
- **当前状态**：`READY WITH CONFIGURATION GATES`（**已通过本地全量隔离测试与临时服务器全链路实机验收；未合并 `main`，未打正式 Git Tag/Release，未部署生产环境**）

---

## 一、交付文档与验收资产索引

| 类别 | 文件路径 | 说明 |
| :--- | :--- | :--- |
| 全量实机审计报告 | [17-staging-full-acceptance-audit-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/17-staging-full-acceptance-audit-report.md) | 覆盖 Staging 初始化、真实 Gmail SMTP/IMAP、R2 公共与加密敏件、SSE、商家交易、R2 异库恢复、在线升级与自动回滚实测记录 |
| 核心运维运行手册 | [V2-DEPLOYMENT-AND-RUNBOOK.md](file:///D:/Project/www.hellopit.com/docs/ops/V2-DEPLOYMENT-AND-RUNBOOK.md) | 两阶段迁移、双进程 Docker 架构、初始化顺序、备份恢复与反代 SSE/安全头配置 |
| 部署与环境变量规范 | [DEPLOYMENT-AND-ENVIRONMENT.md](file:///D:/Project/www.hellopit.com/docs/ops/DEPLOYMENT-AND-ENVIRONMENT.md) | 容器编排、卷隔离、Caddy 生产反代模板与宿主机 Updater 说明 |
| 环境变量模板 | [.env.example](file:///D:/Project/www.hellopit.com/.env.example) | 全量环境变量样例（已校准 `MAIL_FROM` 引号及安全默认值提示） |
| 上线配置门禁说明 | [DEPLOYMENT-CONFIGURATION.md](file:///D:/Project/www.hellopit.com/docs/product/v2/DEPLOYMENT-CONFIGURATION.md) | 官方环境门禁与部署前核查矩阵 |
| 历史设计/审计基线 | [12-final-rc-acceptance-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/12-final-rc-acceptance-report.md) / [16-final-product-experience-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/16-final-product-experience-report.md) | Design System 2.0、术语统一、置顶轮播与双轨实时交互前期审计交付记录 |

---

## 二、验收矩阵与实测指标汇总

| 验证维度 | 实测覆盖情况 | 结果 |
| :--- | :--- | :--- |
| 静态校验与构建 | `pnpm i18n:check`、`pnpm typecheck`、`pnpm lint`、`pnpm build`（冻结基线） | 全部通过（0 错误） |
| 单元 / 集成 / HTTP 全量测试 | `pnpm test`（真实隔离 PostgreSQL 17 + Redis 7） | **95/95 文件、185/185 用例通过**（0 失败/0 跳过） |
| 端到端浏览器回归 | `pnpm exec playwright test`（双主题、390px/1440px、OAuth 同意、置顶轮播、实时通知） | **19/19 用例通过**（0 失败/0 跳过） |
| 实机部署与 `/setup` 初始化 | Ubuntu 24.04 + Docker + Caddy HTTPS；一次性 `/setup` 锁定与 `EMPTY_ALLOWLIST -> DENY` 验证 | 已实测通过 |
| 真实邮件与 RFC 8058 退订 | Gmail SMTP/IMAP 验证码注册、20 封 Worker 队列投递 `sent`、GET 只读 + POST 一键退订 | 已实测通过 |
| 真实 R2 存储与 AES-256-GCM 加密 | 公开 WebP 媒体直取、私有敏件 R2 密文核验与管理员带原因审计解密 | 已实测通过 |
| 双轨实时交互与会话撤销 | 公共 SSE 回复无损草稿加载、私有 SSE `session.revoked` 即时推送与会话失效 `401` | 已实测通过 |
| TL0 商家双轨交易与双盲互评 | TL0 商家审核发布 `sell` 帖、Intent -> 五态交易流转 -> 联系方式披露与撤回 -> 双盲评价 | 已实测通过 |
| 独立 R2 灾备与异库恢复演练 | `pg_dump -Fc` -> 独立桶 `bytemoot-backups` 往返 SHA-256 一致 -> `pg_restore` 8 表行数 100% 一致 | 已实测通过 |
| 在线升级与失败自动回滚演练 | SHA-256 篡改拦截（`failed`）、坏版本健康检查超时自动回滚（`rolled_back`）、正常升级（`succeeded`）及现场还原 | 已实测通过 |

---

## 三、生产环境上线前强配置门禁清单（Configuration Gates）

以下各项在正式合并 `main` 并部署生产环境前必须由运维/负责人确认就绪：

- [ ] **密钥与口令硬化**：替换 `POSTGRES_PASSWORD`、`MERCHANT_IDENTITY_HMAC_KEY_V1`、`MERCHANT_EVIDENCE_ENCRYPTION_KEY` 为高熵随机生产密钥，确保 `/api/health` 返回 `secretsHardened: true`。
- [ ] **人机校验切换生产模式**：配置正式 Cloudflare Turnstile `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`，将 `TURNSTILE_MODE` 由 `fake` 切换为 `cloudflare`。
- [ ] **外部 OAuth 与邮件传输**：配置生产域名回调对应的 GitHub OAuth `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`（`GITHUB_OAUTH_MODE=github`）；配置生产 SMTP 或 HTTP 邮件服务（注意 `MAIL_FROM="..."` 引号格式）并在初始化后配置中央邮箱域名白名单。
- [ ] **对象存储桶隔离**：确保公开附件 `S3_BUCKET`（配合独立 CDN Origin `MEDIA_PUBLIC_BASE_URL`）、商家私有加密敏件 `MERCHANT_EVIDENCE_S3_BUCKET` 与独立账号灾备桶分别物理隔离，并开启自动化定时备份。
- [ ] **反向代理 SSE 与安全头**：在生产 Caddy/Nginx 中配置 `flush_interval -1`（禁缓冲）并显式下发 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy` 与 HSTS 响应头。
- [ ] **官方在线更新签名公钥与 `updater` 服务**：保持正式发布 Ed25519 私钥离线冷存储，仅在 `.env` 配置官方只读 `UPDATE_TRUSTED_PUBLIC_KEY_PEM` 与 `UPDATE_MANIFEST_URL`，宿主机通过 `systemd` 运行 `dist/updater.cjs`。
- [ ] **法律与地区策略启用**：经由 `/admin` 审核并配置适用司法辖区的 `jurisdiction_policies` 与正式法律文档版本。
- [ ] **临时授权服务器资源回收**（如无需保留 Staging）：验收完成后可按需销毁临时云主机 `104.156.252.253` 并轮换本次临时测试期间使用过的凭据与令牌。

---

## 四、当前分支保护与交付冻结声明

- 本分支 `rc/v2.0.0-rc.1` 仅包含经过上述验证的代码与脱敏审计交付文档。
- **尚未执行**：合并至 `main`、创建正式 Git Tag / GitHub Release、部署生产服务器。
- 待收到明确发布批准后，再按标准发布流程合并 `main` 并签发正式版本标签。
