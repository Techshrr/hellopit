# HelloPit 全站无刷新实时更新架构与运维规范

> **对应源码**：`src/shared/realtime/`、`src/app/api/v1/stream/community/route.ts`、`src/app/api/v1/notifications/stream/route.ts`、`src/components/realtime/useRealtimeStream.ts`

---

## 1. 设计目标与产品原则

HelloPit V2 采用 **SSE（Server-Sent Events）+ Redis Pub/Sub + 近期环形缓冲回放** 构建全站轻量、克制、不打断用户操作的实时响应体验：

- **非侵入式信息更新**：新帖与新回复到达时通过顶部提示条（「有 N 篇新帖子，点击查看」、「有 N 条新回复，点击加载」）告知用户，由用户主动触发合并，不自动跳转滚动条或冲掉用户正在输入的草稿与表单。
- **局部原位同步**：回复数、点赞数、置顶轮播状态、交易进度备注、完成声明、通知未读数及后台审核队列在收到实时事件后局部静默同步，不整页刷新页面（禁止在详情加载新回复时调用 `router.refresh()`）。
- **零假实时与可降级**：当网络断连或处于代理缓冲超时环境时，前端自动通过 `Last-Event-ID` 指数退避重连并在断线期切换至低频（30s）安全兜底拉取。

---

## 2. 服务端事件总线与环形补发（`src/shared/realtime/`）

1. **统一事件信封（`RealtimeEvent`）**：
   - `id`：单调递增值 `<ms>-<seq>`（`seq` 三位递增）；Redis 环形缓冲排序分值 `score` 采用相对基准时间戳 `(nowMs - 1_700_000_000_000) * 1_000 + seq`，严格保持在 JavaScript `Number.MAX_SAFE_INTEGER` 安全精度范围内。
   - `kind`：覆盖社区公开事件（`topic.created`、`topic.reply_created`、`topic.updated`、`topic.appended`、`topic.engagement_changed`、`topic.pin_changed`、`topic.moderated`）及私有/管理事件（`engagement.credit_updated`、`merchant.updated`、`trade.intent_updated`、`trade.progress_created`、`trade.transaction_updated`、`trade.report_updated`、`trade.review_updated`、`admin.queue_updated`、`admin.update_run_changed`、`session.revoked`、`notification`、`topic_reply`）。
   - `scope` / `ts` / `payload`：公开频道严格仅携带可公开展示的非敏感摘要字段。

2. **事务后发布与防回放误踢**：
   - 所有业务写操作必须在主 PostgreSQL 事务成功提交后再异步非阻塞调用 `publishRealtimeEvent`，绝不阻塞业务响应或在 Redis 故障时回滚数据库。
   - 每次写入同时广播到对应 Redis Pub/Sub 频道并写入 `hp:rt:buf:<channel>` 有序集合（单频道保留最近 150 条，TTL 900 秒）。
   - **`session.revoked` 例外规则**：仅走实时 `PUBLISH`，**绝不写入环形缓存**，并在回放逻辑中显式跳过，防止用户在会话吊销后重新登录携带历史 `Last-Event-ID` 时被误踢下线。

---

## 3. SSE 接入端点、零丢包顺序与安全隔离

### 3.1 公开社区实时流（`GET /api/v1/stream/community`）
- **访问对象**：匿名访客与已登录用户均可连接（使未登录用户浏览首页、版块与帖子详情页同样享受无刷新实时体验）。
- **查询参数与安全校验**：支持 `tab`、`node`、`topicPublicId`、`lastEventId`（亦读取请求头 `Last-Event-ID`）；所有标识必须通过 `/^[a-zA-Z0-9_-]{1,64}$/` 严格校验，非法输入直接忽略。
- **订阅频道映射**：
  - 指定 `topicPublicId`：`hp:rt:public:topic:<topicPublicId>`；
  - 未指定帖子 ID 时（列表视图）：统一订阅 `hp:rt:public:pins`（保证全站与版块置顶变化直达列表）+ 对应 `node` / `tab` / `global` 频道。
- **背压与限流**：按客户端 IP 限制单源最大 24 条并发连接（`hp:rt:conn:pub:<ip>`），15 秒发送 `: heartbeat` 保活并刷新槽位 TTL。

### 3.2 私有会员与治理实时流（`GET /api/v1/notifications/stream`）
- **访问门禁**：强制调用 `requireVerifiedMember`，匿名或未验证邮箱用户拦截返回 `401` / `403 EMAIL_NOT_VERIFIED`；单账号上限 12 条并发槽位（`hp:rt:conn:user:<accountId>`）。
- **严格隔离订阅范围**：
  - 基础个人频道：`user:notif:<accountId>`、`hp:rt:user:<accountId>`；
  - 商家与交易授权频道：查询 `listTradeAuthorizedMerchantIdsForAccount` 仅订阅当前用户在任且具备 `owner` 或 `trade_manager` 角色的 `hp:rt:merchant:<merchantId>`；**企业 `editor` 角色在数据库与通道层均彻底无法订阅任何交易变更事件**；
  - 管理通道：仅当 `includeAdmin=1` 且身份为 `admin` 或 `moderator` 时追加 `hp:rt:admin`。
- **零丢包订阅顺序**：先挂载 `subscriber.on("message")` 将回放期消息暂存 `pendingBuffer` → 执行 `subscribe` → 执行 `replayRealtimeEvents` 回放并写入 `seenIds` → 按 `seenIds` 去重冲刷 `pendingBuffer` → 下发 `connected` 帧。
- **25 秒长连接权限复核**：周期性通过 `resolveViewerAccess` 复核会话、角色及商家在任授权；一旦发现账户封禁、会话吊销、降权或从某企业撤权，立即执行 `unsubscribe` 退订相应频道，向客户端下发 `session.revoked` 或 `merchant.updated` 并关闭 SSE 流。

---

## 4. 前端共享连接池与无刷新 UI 组件

1. **同 URL 多组件多路复用（`useRealtimeStream.ts`）**：
   - 浏览器在 HTTP/1.1 下同源并发连接受限，且多个全局/局部组件（如顶栏 `NotificationBell`、侧栏 `DailyCheckinCard`、主内容区 `TransactionDetailClient`）同时依赖 `/api/v1/notifications/stream`。
   - `useRealtimeStream` 在模块级通过 `Map<baseUrl, SharedStreamEntry>` 维护引用计数连接池，同页面内多个组件共享 **1 条** 底层 `EventSource`，最后卸载的组件释放时才统一关闭；内置 300 条最近事件 ID 去重与 `1s → 2s → 4s → 8s → 15s` 指数退避重连。
2. **核心实时客户端组件**：
   - `TopicListLiveClient`（首页 `/` 与版块 `/n/[slug]`）：整合 `PinnedTopicCarousel` 与 `TopicListRows`，监听 `topic.created` 弹出横幅提示、原位更新回复/点赞/锁定数，并在 `topic.pin_changed` 时即时重拉置顶列表并按置顶 ID 严格去重普通信息流。
   - `TopicThreadClient`（帖子详情 `/t/[publicId]`）：匿名与登录双态订阅公开主题流；本机刚刚发送的回复通过 `knownReplyIdsRef` 去重避免自己弹提醒；加载新回复时严禁清空用户输入中的 Markdown 草稿、`replyTarget` 与已上传图片附件。
   - 私有及后台组件：`NotificationBell`、`NotificationCenterClient`、`DailyCheckinCard`、`TradeIntentsWorkspace`、`TransactionDetailClient`、`MerchantManageClient`、`AdminConsoleClient`、`AdminUpdatesClient`。

---

## 5. 反向代理与部署配置建议

在 Nginx / Caddy / 负载均衡网关透传 SSE 路由时务必关闭响应缓冲并放宽读超时（例如 Nginx 针对 `/api/v1/stream/community` 与 `/api/v1/notifications/stream` 设置 `proxy_buffering off;`、`proxy_cache off;`、`proxy_read_timeout 3600s;`）；服务端响应已主动下发 `X-Accel-Buffering: no` 与 `Cache-Control: no-store, no-cache, must-revalidate, private`。
