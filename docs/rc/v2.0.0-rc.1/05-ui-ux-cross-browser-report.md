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

## 三、9 张实机屏幕截图清单与视觉核验说明

以下截图均在 `https://staging.hellopit.com` 实机捕获并逐一审阅确认无遮挡、无破版、无硬编码敏感信息：
1. [01-home-desktop-light.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/01-home-desktop-light.png) — 桌面亮色首页（紧凑两栏、节点导航、热议榜）
2. [02-home-desktop-dark.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/02-home-desktop-dark.png) — 桌面暗黑模式首页
3. [03-home-mobile-390.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/03-home-mobile-390.png) — 移动端 `390x844` 自适应首页（零横向滚动条）
4. [04-topic-detail-desktop.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/04-topic-detail-desktop.png) — 讨论与交易主题详情页（线性楼层 `#1`、TradeMeta、RustFS WebP 图片渲染正常）
5. [05-merchant-profile-desktop.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/05-merchant-profile-desktop.png) — 企业商家公开主页（核验事实徽章、口碑评价聚合与免责声明）
6. [06-trade-transaction-detail.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/06-trade-transaction-detail.png) — 交易详情工作台（`Completed` 终态、双方评价、隐藏联系方式审计提示）
7. [07-admin-email-allowlist.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/07-admin-email-allowlist.png) — Admin 后台及中央邮箱域名白名单控制台
8. [08-admin-updates-center.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/08-admin-updates-center.png) — 系统在线更新中心（修复后重抓：`2.0.0-rc.1` + 公网 HTTPS 标签 + 完整升级/篡改拦截/503 自动回滚审计流水）
9. [09-home-en-locale.png](file:///D:/Project/www.hellopit.com/docs/rc/v2.0.0-rc.1/screenshots/09-home-en-locale.png) — `en` 英语视图与未译词条回退简体中文表现
