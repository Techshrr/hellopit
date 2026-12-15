# 06 — 性能、并发安全与稳定性观测报告（`v2.0.0-rc.1`）

> **观测环境**：Authorized Staging 服务器 `144.202.89.35`（`staging.hellopit.com`，Ubuntu 24.04.5 LTS，2 vCPU，3.817 GiB RAM + 8.0 GiB Swap），通过公网 Caddy HTTPS 对全栈 Docker Compose（`web` + `worker` + `postgres:17` + `redis:7` + `rustfs` + `mailpit`）执行实测压测与资源采样。

---

## 一、HTTP 吞吐与延迟实测（`hp_step2_perf_result.json`）

| 压测场景 | 并发度 / 总请求数 | 耗时 (s) | 吞吐 (RPS) | P50 延迟 | P95 延迟 | P99 延迟 | 状态码分布 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **匿名首页与 Topic SSR 混合读** (`anon_home_and_topic_reads`) | 10 并发 / 60 req | `2.57s` | **`23.36`** | `252.2 ms` | `939.9 ms` | `1207.7 ms` | `200: 60`（零错误） |
| **已登录用户 Feed 与 `/me` 接口读** (`auth_feed_and_me`) | 8 并发 / 40 req | `2.43s` | **`16.44`** | `197.0 ms` | `1102.0 ms` | `1130.9 ms` | `200: 40`（零错误） |

> 注：上述延迟包含本地测试机到 `144.202.89.35` 跨公网 TLS 握手与往返网络开销；在 2 vCPU 入门级主机上全请求零 5xx 失败、零超时。

---

## 二、高并发竞态防重与长连接实测

| 专项并发测试 | 并发设置 | 实测状态码与结果 | 验证结论 |
| :--- | :---: | :--- | :---: |
| **同 Trade Party 对同一 Active Trade Topic 并发创建意向** (`concurrent_trade_intent_guard`) | 10 并发 / 10 req（总耗时 `0.52s`，`19.33 RPS`，P50 `267.7 ms`，P95 `488.6 ms`） | **`201 Created`: `1` 条**；**`409 Conflict`: `9` 条** | 数据库主体级部分唯一索引与事务守卫在高并发瞬时冲击下严格只放行 1 条 `Pending` 意向，零重复建单、零 `500`/死锁 |
| **并发 SSE 实时通知流保持** (`sseConcurrent8`) | 8 个并发登录会话建立实时通知流 | **`8/8` 返回 `200 OK`** | Caddy 反向代理 + Next.js SSE 流式响应与 Redis Pub/Sub 稳定并发保持 |

---

## 三、服务器全容器资源占用快照（压测实时 `docker stats`）

压测后即刻在 `144.202.89.35` 采集全部核心容器与中间件指标：

| 容器名称 | CPU 占用率 | 内存使用量 / 宿主机上限 | 运行态说明 |
| :--- | :---: | :---: | :--- |
| `hellopit-staging-web-1` | `3.98%` | `145.1 MiB / 3.817 GiB` | Next.js Standalone 进程内存占用轻量稳定，无 OOM 或持续堆泄漏迹象 |
| `hellopit-staging-worker-1` | `0.06%` | `45.28 MiB / 3.817 GiB` | BullMQ + Outbox 后台守护消费内存低至 ~45 MiB |
| `hellopit-staging-postgres-1` | `4.18%` | `94.12 MiB / 3.817 GiB` | PostgreSQL 17 实测活跃连接数 `26`，远低于默认上限 |
| `hellopit-staging-redis-1` | `3.83%` | `6.137 MiB / 3.817 GiB` | Redis 7 `used_memory_human: 2.75M`（`appendonly yes` 持久化开启） |
| `hellopit-staging-rustfs-1` | `0.10%` | `29.49 MiB / 3.817 GiB` | 自托管 S3 兼容存储轻量常驻 |
| `hellopit-staging-mailpit-1` | `0.84%` | `15.85 MiB / 3.817 GiB` | Staging SMTP 测试接收服务 |

**稳定性综合结论**：全栈 6 个容器总常驻内存仅约 `336 MiB`，远低于 3.817 GiB 物理内存；并发写竞争无死锁与 5xx 报错；Web 与 Worker 支持 `SIGTERM` 优雅退场并自动恢复。
