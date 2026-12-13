# 确立八模块边界纪律、读写分层与公开 ID 分离契约

随着全栈 Modular Monolith 规模扩大，Next.js 项目极易演变为路由与页面直接跨表读写的耦合单体，同时直接暴露数据库自增主键或把中文标题写死进 URL 会带来枚举风险和永久链接失效问题。我们决定将业务代码划分为 `identity`、`taxonomy`、`discussion`、`engagement`、`notification`、`moderation`、`media`、`search` 八个垂直模块，每个模块独占其 Drizzle 表结构与公开 Service，禁止跨模块直接访问或写入对方内部数据表，跨模块协作统一通过公开 Service 或进程内/Outbox 领域事件完成；在交互层统一采用 Server Components 负责首屏读取与 SEO、REST JSON Route Handlers（`/api/v1/*`）负责交互写入与增量拉取；在标识层将对外公开 ID 与内部数据库主键分离，并为用户名变更保留历史别名或重定向。

## Considered Options

- **混用 Next.js Server Actions 与直接跨模块 ORM 查询**：前期开发速度略快，但隐式 RPC 契约不利于 API 独立测试与后续扩展外部客户端，且跨模块直接操作底层表会迅速破坏领域不变量。
- **直接使用数据库自增主键作为公开 URL ID**：实现最简单，但会暴露业务量级且增加资源枚举风险。

## Consequences

- 必须在 CI 中建立自动化静态依赖边界检查，硬性阻断跨模块直接访问内部数据表或内部实现。
- 首页与列表查询必须采用受控批量查询或读模型/冗余计数，避免跨模块调用演变为 N+1 查询性能瓶颈。
- 路由（`/t/<publicId>`、`/n/<slug>`、`/u/<username>`）与 `@提及` 在改名、改标题或迁移 Node 后仍可保持历史链接有效。
- 对外公开 ID 采用 12 位 Base36（数据库唯一约束并处理碰撞重试）；用户名变更保留历史别名或重定向，且账号注销后原用户名永久保留禁止他人抢注或冒用。
