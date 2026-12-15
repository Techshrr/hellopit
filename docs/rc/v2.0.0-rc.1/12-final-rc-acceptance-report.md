# 12 — HelloPit V2 Release Candidate（`v2.0.0-rc.1`）最终综合验收报告

> **验收分支**：`rc/v2.0.0-rc.1`（基于 `main @ e7e5977c61277bae42eccbc6d52ef6cf86e001dd`）  
> **Staging 实例**：`https://staging.hellopit.com`（IP `144.202.89.35`，Ubuntu 24.04.5 LTS，Docker Compose 生产双进程 + 隔离宿主 `hellopit-updater`）  
> **最终评估结论**：**`GO WITH CONFIGURATION GATES`（有条件放行：工程交付与自托管实机验收全面通过，正式开放生产公网流量前须逐项核销配置与第三方商业服务接入门禁）**

---

## 一、执行总览与核心结论

本次针对 HelloPit `v2.0.0-rc.1` 完成了从全仓源码安全审计、供应链扫描、Staging 真实域名 HTTPS 全链路部署、跨浏览器 UI 验证、并发与稳定性观测、V1→V2 数据库迁移与灾难恢复演练、在线更新及故障镜像自动回滚演练、到交付制品打包与独立空白安装复验的全部验证环节：

1. **安全与工程底座稳健**：
   - 12 模块 ESLint 单向依赖守卫通过，非特权 Docker 镜像与 UFW 最小公网暴露面验证通过（PG/Redis/Mailpit/RustFS 仅监听 `127.0.0.1`）。
   - 修复阶段 4 静扫发现与实机阶段暴露的全部 **5 项真实缺陷（`DEF-RC-001`–`DEF-RC-005`，含 P0 在线更新环境覆写漏洞）** 并均补充了对应回归用例与 Staging 二次实机复验。
2. **本地回归与端到端全绿**（全部在最终代码修复后重跑通过，零跳过、零放宽断言）：
   - `pnpm i18n:check`：通过（`zh-CN`: 48、`en`: 46、回退 `zh-CN`: 2）；
   - `pnpm typecheck`：通过（0 错误）；
   - `pnpm lint`：通过（0 错误）；
   - `pnpm build`：通过（Next.js `16.5.1` standalone 产物全路由构建成功）；
   - `FLUSHALL && pnpm test`：**`90/90` 测试文件、`176/176` 测试用例全部通过**；
   - `FLUSHALL && pnpm exec playwright test`：**`10/10` 端到端用例全部通过**（V1 `5/5` + V2 `5/5`）。
3. **诚实声明外部服务与上线门禁（Configuration Gates）**：
   - 以下四类生产外部第三方集成因 Staging 采用独立自托管替代/测试态适配器，在 RC 阶段明确标记为 **`NOT VERIFIED`**，严禁未测先上线：
     1. 生产 `Cloudflare Turnstile` 真实 Siteverify；
     2. 生产公网 `GitHub OAuth App` 真实三方授权回调；
     3. 第三方公网 ISP 邮件收件送达率与域名 `SPF / DKIM / DMARC`（Staging 实测自托管 `Mailpit` SMTP/MIME/RFC 8058）；
     4. 独立生产域名媒体 CDN 与外部商用 KYC/KYB 服务商（Staging 实测自托管 `RustFS` + Caddy `/_media/*` 沙箱代理与私有敏件桶）。
   - 同时须按 [10-deployment-configuration-gates.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/10-deployment-configuration-gates.md) 完成 8 份执业律师审定法律正文、首发地区开放表、数据留存天数及产品审批的积分/交易风控参数配置。

---

## 二、全维度实测总表

| 验证维度 | 实测关键指标与覆盖事实 | 详细报告链接 | 状态 |
| :--- | :--- | :--- | :---: |
| **全量源码、供应链与安全渗透** | `pnpm audit` 生产高危已缓释、`AUD-P0-01`–`P3-01` 全闭环、公网 CSRF/SSRF/越权/SQLi/爆破限流全拦截 | [01-source-and-security-audit.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/01-source-and-security-audit.md) | **PASS** |
| **全需求可追溯矩阵** | V1 (`T01`–`T22` / 61 US) + V2 (`Q1`–`Q17` / `V2-T01`–`T20`) + 63 邮件场景/62 模板 + RC 引导/更新全映射（外部服务已标 `NOT VERIFIED`） | [02-requirement-traceability-matrix.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/02-requirement-traceability-matrix.md) | **PASS** |
| **Staging 全功能实机闭环** | Step 1 `/setup` + 白名单 -> V1 社区/RustFS WebP/308改名/重验证换绑/Node隐藏404 -> V2 法律`409`门禁/双轨商家/敏件`FormData`入私桶/交易五态/互评举报/账号注销 | [03-functional-acceptance-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/03-functional-acceptance-report.md) | **PASS** |
| **邮件治理与外部服务边界** | Mailpit 真 SMTP `multipart/alternative`、RFC 8058 一键退订（GET 只读）、中央白名单 `403` 与移除复阻（第三方外部生产服务显式 `NOT VERIFIED`） | [04-email-and-external-services-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/04-email-and-external-services-report.md) | **PASS（自托管） / GATE（外部）** |
| **跨浏览器 UI/UX 与 SEO** | Chromium (6 视口)、Firefox (2 视口)、WebKit (2 视口) 零横向溢出；`/icon.svg` 修复后控制台 0 报错；9 张实机截图存放在 `docs/rc/v2.0.0-rc.1/screenshots/` 并打包为 `docs/rc/v2.0.0-rc.1/HelloPit-v2.0.0-rc.1-UI-Screenshots.zip`；`robots.txt`/`sitemap.xml` 与 `en` 回退验证 | [05-ui-ux-cross-browser-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/05-ui-ux-cross-browser-report.md) | **PASS** |
| **性能、高并发与资源稳定性** | 匿名读 `23.36 RPS`、已登录读 `16.44 RPS`、10 并发建单 `201×1 + 409×9`、8 路并发 SSE `8/8`、全栈 6 容器总内存 ~`336 MiB` | [06-performance-and-stability-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/06-performance-and-stability-report.md) | **PASS** |
| **数据库迁移升级与灾难恢复** | V1→V2 增量升级 `592 ms`（35 迁移 + 2 Stage B + 0 失效索引）；在线 `pg_dump`/`pg_restore` `395 ms` 十表 100% 吻合；Redis AOF 409/409；SIGTERM 钩子 `5 ms` / 全恢复 `4715 ms` | [07-database-upgrade-and-dr-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/07-database-upgrade-and-dr-report.md) | **PASS** |
| **隔离在线更新与故障自动回滚** | 真实镜像 `2.0.0 -> 2.0.1` 升级成功（`lokda974bnjw`）；篡改包被 SHA-256 拒绝；真实 `2.0.2` HTTP 503 容器触发自动回滚恢复 `hellopit:2.0.1`（`6zslchbb70ab`）且业务表零丢失；`2.0.0` 降级拦截 | [08-online-update-acceptance-report.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/08-online-update-acceptance-report.md) | **PASS** |
| **缺陷发现与闭环台账** | `DEF-RC-001`–`DEF-RC-005` + `AUD-P0-01`–`AUD-P3-01` 完整根因、修复与回归验证证据 | [09-defects-and-fixes-log.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/09-defects-and-fixes-log.md) | **PASS** |
| **生产部署配置门禁清单** | Staging 临时配置隔离说明与生产上线强阻断配置项逐一对照 | [10-deployment-configuration-gates.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/10-deployment-configuration-gates.md) | **READY WITH GATES** |
| **发布制品校验和与空白安装** | 源码包、Docker 镜像、迁移包、CycloneDX 1.5 SBOM（672 组件）、UI 截图合集 ZIP `SHA256SUMS` 9/9 通过；独立 `hp-clean-verify` 空白安装 `35/2` 迁移与 `/api/health`/`/setup` 200 通过并清理 | [11-release-artifacts-and-checksums.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/11-release-artifacts-and-checksums.md) | **PASS** |

---

## 三、签收放行声明

1. 本次 RC 验证全程在独立验收分支 `rc/v2.0.0-rc.1` 上完成，**未合并至 `main`**、**未提前打 `v2.0.0` Git Tag**、**未发布 GitHub Release**，且 Staging 实例 `https://staging.hellopit.com` 已恢复并稳定运行于 `2.0.0-rc.1` 供产品负责人随时审阅。
2. 建议产品与运维团队在确认 Staging 界面与流程、并按 [10-deployment-configuration-gates.md](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/10-deployment-configuration-gates.md) 核销所有生产外部凭证与法务参数后，即可批准将 `rc/v2.0.0-rc.1` 合并至 `main` 并签发正式版本 `v2.0.0`。
