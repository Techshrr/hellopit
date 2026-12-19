# HelloPit 法律合规、隐私请求、持久化备份、在线升级与安全说明

> **适用版本**：`2.0.0-rc.1` · **对应源码**：`src/modules/legal/`、`src/modules/updater/`、`src/updater/`、`docker-compose.yml`

---

## 1. 法律政策体系与注册单勾选同意模型

1. **8 份标准法定文档目录（`/legal` 与 `/legal/[slug]`）**：
   - 服务条款（`terms-of-service`）、隐私政策（`privacy-policy`）、可接受使用规范（`acceptable-use-policy`）、商家服务条款（`merchant-terms`）、交易免责声明（`trade-disclaimer`）、知识产权与版权政策（`ip-copyright-policy`）、内容举报与处置政策（`content-reporting-policy`）、Cookie 与本地存储政策（`cookie-policy`）。
   - 所有文档版本一经发布不可变；支持管理员发布常规修订或勾选「重大条款变更强制重签」，后者使未重新确认最新版本的受影响账户在写操作端点收到 `409 LEGAL_ACCEPTANCE_REQUIRED`。
2. **注册流程统一单勾选同意与服务端强校验（`#reg-accept-legal`）**：
   - `/register` 保留单个清晰的必选确认框，明确覆盖全部 4 份注册范围政策：《服务条款》《可接受使用政策》《隐私政策》及《Cookie 政策》；条款链接均以独立新窗口打开，绝不破坏用户已输入的表单草稿与邮箱验证码。
   - `POST /api/v1/auth/register` 对协议同意字段实施**无条件服务端强制校验**——直接调用 API 省略同意字段或任一字段为 `false` 均立即返回 `400 LEGAL_CONSENT_REQUIRED`，禁止绕过前端开户；提交成功后服务端同步将全部 4 份 `requiredAtScope === "registration"` 政策的最新版本写入 `legal_acceptances`（含时间戳、IP/UA 摘要及版本编号）。
3. **第三方 GitHub OAuth 与 Google OAuth 2.0 / OIDC 首次注册协议确认闭环（`/oauth/consent`）**：
   - HelloPit V2 当前认证体系支持邮箱密码、GitHub OAuth 与 Google OAuth 2.0 / OIDC 三轨登录（受中央邮箱域名白名单约束）。
   - 已绑定账号通过 GitHub / Google OAuth 二次登录直接签发会话；首次通过任一 OAuth 注册的新账号在回调核验邀请制开关、中央邮箱域名白名单与邮箱防接管保护后，先暂存受限一次性确认上下文于 Redis（TTL 600s）并跳转 `/oauth/consent`，**未明确勾选全部 4 份注册政策并提交对应 `complete-signup` 接口前绝不在数据库创建账号或颁发会话**；确认提交后原子开户、记录全部 4 份 `legal_acceptances` 并颁发会话。

---

## 2. 地区准入控制与隐私权利请求

- **ISO 3166-1 四维地区门禁（Jurisdiction Feature Gate）**：
  - 分离评估会员居住地、个人商家身份核验所属地、企业注册成立地与实际经营地；未在后台 `/admin?section=compliance` 启用的国家/地区默认禁止发起商家入驻与认证申请（返回 `403 JURISDICTION_RESTRICTED`），绝不仅依赖客户端 IP 判断身份。
- **双轨隐私权利请求入口（`/legal/privacy-requests`）**：
  - 已验证账户可在登录会话内直接提交导出/删除/更正请求并在合规 SLA 内安全下载脱敏导出归档。
  - **非白名单原邮箱及失权自救入口**：原绑定邮箱失去白名单资格或账户停用用户，可通过公开隐私请求接口完成额外身份核验并绑定合规交付渠道（支持通过在线受控会话安全下载或经审核后由管理员完成合规人工交付），全程遵循 `EMPTY_ALLOWLIST -> DENY` 不向非白名单域名外发自动邮件。
- **账号注销与法定清除墓碑（`purge_tombstones`）**：
  - 账户注销或匿名化后立即清理邮箱绑定、自定义头像二进制（`account_avatars` 与 `accounts.avatar_url`）与凭据、吊销全部会话并实时下发 `session.revoked`，保留历史讨论所需的匿名归属占位，同时永久锁定原用户名防止他人冒用；原邮箱在通过全新注册与邮箱验证后允许以 `TL0` 重新起步。
  - 若因合规/隐私请求物理清除了特定帖子或回复（`legalPurgeContent`），系统清空原文/附件/搜索索引/Redis 缓存并在 `purge_tombstones` 留下不含原文的脱敏墓碑；运维从历史备份回滚数据库时必须回放未过期墓碑规则，确保已删除隐私内容不因备份恢复而复活。

---

## 3. 容器持久化、数据备份与在线更新隔离安全

1. **Docker Compose 有状态卷配置（`docker-compose.yml`）**：
   - `hellopit_pg_data` 持久化挂载 PostgreSQL 17 `/var/lib/postgresql/data`；
   - `hellopit_redis_data` 持久化挂载 Redis 7 AOF `--appendonly yes` 目录 `/data`；
   - 生产使用 S3 兼容对象存储保存公开图片与加密商家敏件（通过 `S3_BUCKET` 与 `MERCHANT_EVIDENCE_S3_BUCKET` 严格隔离）；在线升级与定时备份应挂载持久主机卷或专用对象存储（对应 `UPDATE_BACKUP_DIR`、`UPDATE_ARTIFACTS_DIR`）。
2. **安装向导与后台入口安全隔离**：
   - `/setup` 仅在无活跃超级管理员时可用，需使用宿主机 CLI `node dist/init-setup-token.cjs` 签发的一次性高熵 Token 完成初始化，成功后永久锁定（再访问重定向至 `/login`）。
   - 普通会员通过 `/login` 使用邮箱密码、GitHub OAuth 或 Google OAuth 登录（完全不展示管理员用户名提示）；管理员通过独立入口 `/admin/login` 凭用户名或邮箱登录 `/admin`，并受密码重验证（`reauthenticate`）保护。
3. **Web 进程零特权在线更新机制（`/admin/updates` + `hellopit-updater`）**：
   - Web HTTP 进程严禁挂载 `docker.sock` 或调用系统命令，仅在 `/admin/updates` 核验 Ed25519 签名清单、Expand-Contract 标记与磁盘/健康预检后写入 `system_update_runs` 排队记录；
   - 独立守护进程 `dist/updater.cjs` 认领任务后执行二次验签、`pg_dump -Fc` 全库备份、制品 SHA-256 核验、受控维护模式、镜像切换、`dist/migrate.cjs` 迁移及 `/api/health` 校验；任意步骤失败自动清理或回滚至上一可用镜像并完整保留数据库与 Redis 状态。
