# 05 — UI / UX、跨浏览器与 SEO 实机验收报告（`v2.0.0-rc.1`）

> **验收工具与方式**：本地真实 Playwright 多引擎二进制（`chromium-1228`、`firefox-1578`、`webkit-2395`）直连 `https://staging.hellopit.com` 验证；所有截图保存于 [docs/rc/v2.0.0-rc.1/screenshots/](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/) 且均已人工打开逐张核验。

---

## 一、三引擎跨浏览器与全视口实测矩阵（`hp_step2_ui_result.json` + `hp_step3_ui_recheck.json`）

### 1.1 匿名公开页面与核心交互路径实测（32 项自动化页面检查）

| 浏览器引擎 | 视口尺寸 | 验证页面路径 | HTTP | 横向溢出 (`overflowPx`) | `consoleErrors` / `pageErrors` |
| :--- | :---: | :--- | :---: | :---: | :--- |
| **Chromium** | `1920x1080` | `/` | `200` | `0` | `0 / 0` |
| **Chromium** | `1440x900` | `/`、`/n/trade-market`、`/t/6w7rbp1xzmzo`、`/t/5ugbnxtpttqz`（修 `icon.svg` 后复验）、`/merchants/rc-cloud-zsk5f`、`/search?q=TOKYO`、`/legal`、`/login` | `200` | **`0`** | **`0 / 0`**（`/icon.svg` 返 `200`） |
| **Chromium** | `1280x800` | `/`、`/t/5ugbnxtpttqz` | `200` | `0` | `0 / 0`（`/t/5ugbnxtpttqz` 于 `icon.svg` 部署前曾现 1 条 `/favicon.ico` 404，已修复并复验清零） |
| **Chromium** | `768x1024`（平板） | `/`、`/t/5ugbnxtpttqz` | `200` | `0` | `0 / 0` |
| **Chromium** | `390x844` / `375x812`（移动） | `/`、`/t/5ugbnxtpttqz` | `200` | **`0`** | `0 / 0` |
| **Firefox** | `1440x900` | `/`、`/t/6w7rbp1xzmzo`、`/merchants/rc-cloud-zsk5f` | `200` | `0` | `0 / 0` |
| **Firefox** | `390x844` | `/`、`/t/5ugbnxtpttqz` | `200` | `0` | `0 / 0` |
| **WebKit** | `1440x900` | `/`、`/t/6w7rbp1xzmzo`、`/merchants/rc-cloud-zsk5f` | `200` | `0` | `0 / 0` |
| **WebKit** | `390x844` | `/`、`/t/6w7rbp1xzmzo`、`/merchants/rc-cloud-zsk5f` | `200` | `0` | `0 / 0` |

### 1.2 登录态交易工作台与管理后台复核
- `/transactions/1n6y2fqn0un7`（已认证 Member 视口 `1440x900`）：HTTP `200`，`overflowPx: 0`，`consoleErrors: []`，`pageErrors: []`；
- `/admin`（Super Admin 治理台 `1440x900`）：HTTP `200`，`overflowPx: 0`，`consoleErrors: []`，`pageErrors: []`；
- `/admin/updates`（在线更新中心 `1440x900`，`DEF-RC-004` 与 Step 3B 完成后重抓）：HTTP `200`，表单标签明确展示「官方更新清单地址（仅支持公网 HTTPS）」，当前安装版本展示 `2.0.0-rc.1`，历史升级与 `rolled_back` / `failed` / `succeeded` 日志全量清晰展示。

---

## 二、亮暗主题、多语种切换与 SEO 收录门禁

| 专项检查项 | 实测观测结果 | 判定 |
| :--- | :--- | :---: |
| **默认与多语言切换（`zh-CN` / `en`）** | 默认访问 `<html lang="zh-CN">`，正文信息密度克制且中文排版自然；点击语言切换后无前缀 URL 保持不变，`<html lang="en">` 与界面切换即时生效；缺失英文键值自动按约定回退简体中文 | **PASS** |
| **亮色 / 暗黑主题切换** | `01-home-desktop-light.png` 与 `02-home-desktop-dark.png` 实机对比确认对比度与两栏布局均清晰稳定 | **PASS** |
| **SEO 基础元数据与 Canonical** | 首页与主题页输出正确 `<title>`、`<h1>` 与 `canonical`（`https://staging.hellopit.com/...`） | **PASS** |
| **`/robots.txt` 与 `/sitemap.xml`** | `robotsOk: true`（包含 `User-agent: *` 与 `sitemap.xml` 指引）；`sitemapHasUrls: true`（包含公开主题 `5ugbnxtpttqz`，且不含 Moderator 隐藏主题与联系方式） | **PASS** |
| **Staging 反搜索引擎意外收录防护** | Caddy 边缘强制附带响应头 `X-Robots-Tag: noindex, nofollow, noarchive`（生产部署移除测试 `X-Robots-Tag` 即可正常收录） | **PASS** |

---

## 三、9 张实机屏幕截图清单、相对路径与视觉核验说明

所有原始截图均统一保存于仓库相对路径 `docs/rc/v2.0.0-rc.1/screenshots/`（并已打包至 `docs/rc/v2.0.0-rc.1/HelloPit-v2.0.0-rc.1-UI-Screenshots.zip`），逐张核验确认文件大小、PNG 分辨率、视觉内容完整无遮挡、无破版且无敏感信息：

| 序号 | 仓库相对路径 | 分辨率 | 文件大小 (Bytes) | SHA-256 | 实机核验页面内容 |
| :-: | :--- | :---: | :---: | :--- | :--- |
| `01` | [`docs/rc/v2.0.0-rc.1/screenshots/01-home-desktop-light.png`](./screenshots/01-home-desktop-light.png) | `1440x900` | `91,611` | `af09501c5220c950372fe5d9ae5d70fef976891ea901932bbd38c6466e8df093` | 桌面亮色首页（紧凑两栏、节点导航、热议榜） |
| `02` | [`docs/rc/v2.0.0-rc.1/screenshots/02-home-desktop-dark.png`](./screenshots/02-home-desktop-dark.png) | `1440x900` | `90,762` | `addc2c34a538d88f5b59c8ea8b51f09344077c45d90ac190ef85cd3b6df6f404` | 桌面暗黑模式首页（主题持久化切换） |
| `03` | [`docs/rc/v2.0.0-rc.1/screenshots/03-home-mobile-390.png`](./screenshots/03-home-mobile-390.png) | `390x844` | `58,363` | `c320a842723e71912d11b19dfed6d487cf25f8f0c91d2738dedbcd15530c1200` | 移动端 `390x844` 自适应首页（零横向溢出） |
| `04` | [`docs/rc/v2.0.0-rc.1/screenshots/04-topic-detail-desktop.png`](./screenshots/04-topic-detail-desktop.png) | `1440x900` | `57,250` | `c6defac244f074932769ab42d8b1c374769934b90e38e8d212a7ca19f69b2863` | 讨论与交易主题详情页（线性楼层 `#1`、TradeMeta、RustFS WebP 图） |
| `05` | [`docs/rc/v2.0.0-rc.1/screenshots/05-merchant-profile-desktop.png`](./screenshots/05-merchant-profile-desktop.png) | `1440x900` | `73,938` | `17096a20731fab8cf3a18fd9725c2291b1b8195bf0cf8b0fa6713a1dd70ef489` | 企业商家公开主页（核验事实徽章、口碑评价聚合与免责声明） |
| `06` | [`docs/rc/v2.0.0-rc.1/screenshots/06-trade-transaction-detail.png`](./screenshots/06-trade-transaction-detail.png) | `1440x900` | `98,629` | `018b299b9dd3a2e6b90cafa73f91725fcb7f633864b51a9d3fec72cd2949b4ba` | 交易详情工作台（`Completed` 终态、双方互评、隐藏联系方式提示） |
| `07` | [`docs/rc/v2.0.0-rc.1/screenshots/07-admin-email-allowlist.png`](./screenshots/07-admin-email-allowlist.png) | `1440x900` | `101,172` | `f67f3d213f5d7818169dc7366657b9b39cbbd8e5123d13752661ae535adc44e1` | Admin 后台及中央邮箱域名白名单控制台 |
| `08` | [`docs/rc/v2.0.0-rc.1/screenshots/08-admin-updates-center.png`](./screenshots/08-admin-updates-center.png) | `1440x3374` | `563,988` | `1f16fb9bbdf3b45ed5d95cbd92c88348efc61d8a50e62cc3225a0d6a471daffe` | 系统在线更新中心（修复后重抓：`2.0.0-rc.1` + 公网 HTTPS 标签 + 全量升级/篡改拦截/503 自动回滚审计流水） |
| `09` | [`docs/rc/v2.0.0-rc.1/screenshots/09-home-en-locale.png`](./screenshots/09-home-en-locale.png) | `1440x900` | `90,607` | `18df59b58d419add7229b002a055316554ee54ed70493c9a1305e92c72f9ca25` | `en` 英语视图与未译词条回退简体中文表现 |

### 3.1 截图汇总压缩包（UI Screenshots Archive）

- **压缩包相对路径**：[`docs/rc/v2.0.0-rc.1/HelloPit-v2.0.0-rc.1-UI-Screenshots.zip`](./HelloPit-v2.0.0-rc.1-UI-Screenshots.zip)
- **文件大小**：`1,164,979` bytes（包含上述全部 `9` 张 PNG，无目录嵌套）
- **SHA-256 校验和**：`7d77866a5ead13f92c30593621cb0ae7fc3f394df727ec35943f940983ce373d`（已纳入全量发布目录 `SHA256SUMS`）
