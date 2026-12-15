# 11 — Release Candidate 交付制品清单、校验和与空白安装复验报告（`v2.0.0-rc.1`）

> **制品存储位置（Authorized Staging Server）**：`root@144.202.89.35:/opt/hellopit-release/v2.0.0-rc.1/`  
> **安全红线确认**：全量制品均在剔除 `.git`、`node_modules`、`.next`、本地测试结果及一切 `.env` 密钥文件后构建，经 `tar -tzf` 校验零敏感文件夹带；未提前向 GitHub 创建正式 Release 或 `v2.0.0` Tag。

---

## 一、交付制品清单与 `SHA256SUMS`

| 文件名 | 大小 (Bytes) | SHA-256 校验和 | 说明 |
| :--- | :---: | :--- | :--- |
| `.env.example` | `3,665` | `c8e6307c34acae3900e737730ab3fc2f353d9a51d37e41f7f782fc393554369e` | V2 + RC 完整生产环境变量模板（无真实密钥） |
| `CHANGELOG.md` | `5,663` | `309471bfcbc6980e90d4c82373392c3477efd8f0c03a06da6c30eda119f3bf62` | `v2.0.0-rc.1` 变更记录与 RC 缺陷闭环说明 |
| `HelloPit-v2.0.0-rc.1-UI-Screenshots.zip` | `1,164,979` | `7d77866a5ead13f92c30593621cb0ae7fc3f394df727ec35943f940983ce373d` | `9` 张 Staging 实机 UI 验收 PNG 截图合集（同仓保存于 `docs/rc/v2.0.0-rc.1/HelloPit-v2.0.0-rc.1-UI-Screenshots.zip`，原始 PNG 位于 `docs/rc/v2.0.0-rc.1/screenshots/`） |
| `RELEASE-NOTES-v2.0.0-rc.1.md` | `4,084` | `cdcc7dbafca64fee75801aba45c52984c33d01144ac5c369d21827358bc09f1a` | RC 发布说明与配置门禁指引 |
| `docker-compose.yml` | `2,378` | `e7618def35ac595ea7564e76e7b3c1f55556a69183d339975dff2de02fb9a165` | 双进程（Web + Worker）与 PostgreSQL 17 / Redis 7 标准编排 |
| `drizzle-v2.0.0-rc.1.tar.gz` | `207,299` | `5cbb6aa9522dfbe88960ec85d25c5a5e0a393aec560815c8408233b0fc69492c` | 全量 `0000`–`0034` PostgreSQL 迁移文件包 |
| `hellopit-v2.0.0-rc.1-image.tar.gz` | `91,258,661` | `e67f8b16795a990897f9ddd5cec8118dc34d8343d525f9a869f7b31c091e5e82` | 生产形态 `hellopit:2.0.0-rc.1` Docker 导出包（镜像 ID：`sha256:27766504f5d3219581d4de7b207e64a87d33c2890bb13a54948762c140317066`） |
| `hellopit-v2.0.0-rc.1-sbom.cdx.json` | `309,553` | `fd0a2a36fa9daba3180753d6ff23d365b39980655a8bb914ac3805d1e5b9647b` | CycloneDX `1.5` JSON 软件物料清单（解析自 `package.json` + `pnpm-lock.yaml`，共 **`672` 个组件**且 **`672/672` 均带 SHA-512 完整性哈希**） |
| `hellopit-v2.0.0-rc.1-src.tar.gz` | `2,325,570` | `5ddfd9a4de08dc848567d8e22f4ca56f993edd47815afba2971c9ca78d37381e` | 含全量修复代码的干净源码归档（`885` 项；已检查不含 `.env` / `node_modules` / `.git` / `.next`） |

全目录执行 `sha256sum -c SHA256SUMS` **9/9 全部返回 `OK`**。

---

## 二、制品独立空白安装验证演练（Clean-Install Drill — PASS）

为证明交付归档不依赖开发机或 Staging 既有状态，直接在服务器上彻底隔离的 `/tmp/hellopit-artifact-verify`（Compose 项目名 `hp-clean-verify`，仅监听 `127.0.0.1:13000` 与全新 PostgreSQL/Redis 卷）使用上方制品包执行从零安装验证：

1. **提取源码与导入镜像**：解压 `hellopit-v2.0.0-rc.1-src.tar.gz` 并运行 `docker load -i hellopit-v2.0.0-rc.1-image.tar.gz`（零本地重新编译源码）；
2. **启动并观测两阶段自动迁移**：`docker compose -p hp-clean-verify up -d --no-build` 正常启动；
   - `drizzle.__drizzle_migrations` 行数：**`35`**（`0000`–`0034` 完整执行）；
   - `drizzle.drizzle_online_migrations` 行数：**`2`**（Stage B 并发索引与 `VALIDATE CONSTRAINT` 完整完成）；
3. **验证冷启动安全门禁与 `/setup`**：
   - `GET http://127.0.0.1:13000/api/health` 返回 HTTP `200`：`{"status":"ok","version":"2.0.0-rc.1","checks":{"postgres":"ok","redis":"ok","emailAllowlist":"empty_default_deny","secrets":"hardened"},"allowlistConfigured":false,"secretsHardened":true}`；
   - `GET http://127.0.0.1:13000/setup` 返回 HTTP **`200`**；
4. **完全清理**：演练后立即执行 `docker compose -p hp-clean-verify down -v` 并删除 `/tmp/hellopit-artifact-verify`，确认无残留容器、卷或网络，且 `hellopit-staging` 服务完全未受影响。
