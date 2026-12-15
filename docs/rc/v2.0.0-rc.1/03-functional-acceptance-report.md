# 03 — 全功能与产品规格实机验收报告（`v2.0.0-rc.1`）

> **验收环境**：`https://staging.hellopit.com`（真实 HTTPS + PostgreSQL 17 + Redis 7 + BullMQ Worker + RustFS S3 + Mailpit SMTP）  
> **数据来源**：Step 1 冷启动基线（`hp_step1_result.json`）、Step 2 全链路实机剧本（`hp_step2_result.json`，后缀 `zsk5f`）与额外功能回归剧本（`hp_step2_extra_result.json`）。

---

## 一、冷启动初始化与系统配置验收（Step 1）

1. **未初始化拦截与安全基线**：初始 `GET /api/v1/setup/status` 返回 `initialized: false, adminCount: 0, allowlistConfigured: false, hasPendingSetupToken: true`；此时未添白名单注册账号直接返回 `403 EMAIL_DOMAIN_NOT_ALLOWED`。
2. **受控首位 Super Admin 引导**：在服务器容器运行一次性 CLI 签发引导 Token，提交 `/api/v1/setup/complete`（HTTP `201`）创建 `staging_admin`（`publicId: t4ygre2125dh`, `role: admin`, `trustLevel: 7`, `emailVerified: true`）；二次重放立即被拒并返回 `409 ALREADY_INITIALIZED`。
3. **管理员重验证、白名单配置与基线内容装配**：
   - `staging_admin` 通过用户名登录后完成密码重验证（`200`），添加 `staging.hellopit.com` 与 `example.com` 至白名单（`201`）；`/api/health` 随即转为 `version: "2.0.0-rc.1", allowlistConfigured: true, secretsHardened: true`；
   - 启用地区 `JP`、`US`，显式禁用 `AQ`（用于准入拦截测试）；发布全部 8 份法定文档（`1.0.0-staging`）；创建 Tab（`tech` / `trade`）及 4 个公开 Node（`general`、`questions`、`trade-market`、`hosting`）。

---

## 二、HelloPit V1 社区与基础安全全链路（Step 2）

| 功能域 | 实机验收动作与观测证据 | 结果 |
| :--- | :--- | :---: |
| **注册、验证门禁与密码重置** | 注册 6 名测试用户；未验证期写接口严格返回 `403 EMAIL_NOT_VERIFIED`；从 `Mailpit` 捕获真实注册邮件激活为 `TL0`；执行找回密码与密码修改后验证旧 Session 立即失效 | **PASS** |
| **用户名修改与历史重定向** | 测试用户成功改名并校验进入 180 天冷却期限制；访问原 `/u/<旧用户名>` 路径实测返回 **`308 Permanent Redirect`** 指向新用户名主页 | **PASS** |
| **换绑邮箱双阶段闭环** | 密码重验证后申请更换绑定邮箱，向新旧邮箱分别投递确认链接与安全告警，新邮箱验证完成后切换生效，原会话全过程不断线 | **PASS** |
| **RustFS 真实图片上传与隔离代理** | 上传真实图片重编码为 WebP 并清除 EXIF（公开访问地址 `https://staging.hellopit.com/_media/images/2026/12/oq5lxexj4zvr.webp`）；Caddy 附带 `Content-Security-Policy: default-src 'none'; sandbox` 与 `X-Content-Type-Options: nosniff`；SVG 上传及伪造 Magic Bytes 文件均被拒绝；私有敏件桶公网不可直达 | **PASS** |
| **Discussion / Engagement / Search / SSE** | 创建主题（`topicPublicId: 6w7rbp1xzmzo`）、线性楼层回复、Append、点赞/收藏/忽略、全文搜索及 SSE 实时通知；配置门禁前请求签到准确拦截返回 `CREDIT_POLICY_NOT_CONFIGURED`，配置测试积分策略后签到与不可变 Credit Ledger 入账正常；Node 维度 Moderator 违规隐藏后对普通访客返回 `404` 并移出搜索，跨 Node 越权管理返回 `403` | **PASS** |

---

## 三、HelloPit V2 全球化、商家与轻量交易全链路（Step 2）

| 功能域 | 实机验收动作与观测证据 | 结果 |
| :--- | :--- | :---: |
| **法务大版本更新重签门禁** | 将 `Terms of Service` 发布新 Major 版本（`2.0.0-rc-drill`）后，未重签用户的受控写请求即刻返回 **`409 LEGAL_ACCEPTANCE_REQUIRED`**，重新确认接受后（`201`）立即恢复正常操作；同时公开浏览、登出、退订与注销通路不被封锁 | **PASS** |
| **双轨商家体系与权限隔离** | 成功认证企业商家（`slug: rc-cloud-zsk5f`）与个人商家（`slug: rc-bob-zsk5f`）；`Verified` 企业商家即使关联账号处于 `TL0–TL2` 亦可豁免代表企业发 `Trade Topic`（`5ugbnxtpttqz`），而个人无商家 `TL0` 发交易帖被拒；`Editor` 试图接单返回 `403` 且无法窥探卖方交易意向或联系方式；认证敏件使用 `FormData` 上传并加密落入 `hellopit-evidence` 私有桶 | **PASS** |
| **Trade Intent 与 Transaction 五态闭环** | 创建两笔独立交易记录（`tx1: 1n6y2fqn0un7`、`tx2: ediz0gvpjt6d`）；`CompletionPending` 状态下试图直接取消被 **`409`** 保护拦截；禁止同一 Actor Member 双向自签；双方确认进入 `Completed` 后自动隐藏受控交换的联系方式（`contactsHiddenByTerminalStatus: true`） | **PASS** |
| **交易异常举报与双盲评价** | 针对交易提交异常举报后不影响 `Completed` 状态、不开放仲裁赔偿、严格屏蔽内部审核备注；双方提交评价后同步公开并更新商家主页信誉统计 | **PASS** |
| **隐私导出与账户注销** | 账户注销前必须经高敏重验证（未重验证返回 `403 REAUTH_REQUIRED`），确认注销后吊销全量会话（后续接口 `401`），匿名化展示并保留不可逆历史上下文 | **PASS** |
| **安全负向矩阵** | 无同源 Origin/Referer 写请求 `403` 拦截、非 Admin 访问 `/api/v1/admin/updates` 返回 `403`、SSRF 内网/环回 manifest 地址返回 `400`、SQLi 搜索注入安全转义返回 `200`、全接口 `Cache-Control: private, no-store`、连续失败登录触发 `429 RATE_LIMITED` | **PASS** |
