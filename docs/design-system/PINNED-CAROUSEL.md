# HelloPit 多置顶帖聚合与轮播组件规范（PinnedTopicCarousel）

- **版本**: V2.0
- **关联迁移**: `drizzle/0035_pinned_topics_metadata.sql` 与阶段 B `20261216_01_topics_active_pinned_idx`、`20261216_02_validate_topics_pin_scope_chk`
- **核心组件**: `src/components/discussion/PinnedTopicCarousel.tsx`

---

## 1. 数据模型与排序优先级

在 `topics` 表中维护置顶扩展元数据：

- `is_pinned`：是否处于置顶状态（取消置顶或到期后自动重置为 `false`）；
- `pin_scope`：置顶生效范围，受数据库 `CHECK` 约束仅允许 `global`（全站置顶）与 `node`（版块置顶）；
- `pin_priority`：整数排序权重，数值越大越靠前；
- `pin_expires_at`：可选到期时间戳（`timestamptz`），留空表示长期置顶直至人工取消。

### 视图聚合口径

- **全站首页（`/`）**：仅展示未过期的 `global` 置顶帖；
- **分类首页（`/?tab=...`）**：展示 `global` 置顶帖，以及属于当前分类下属版块的 `node` 置顶帖；
- **版块页面（`/n/[slug]`）**：展示 `global` 置顶帖，以及当前版块自己的 `node` 置顶帖；
- **排序优先级**：`pin_scope = 'global'` 永远优先于 `'node'` → `pin_priority DESC` → `updated_at DESC`；
- **普通列表严格去重**：当前视图已聚合进置顶栏的帖子，`listTopics(..., { excludePinned: true })` 会在 SQL 层过滤，避免同一帖子在顶部置顶栏与下方列表同时出现两次。

---

## 2. 展示形态与零高度抖动原则

1. **0 条置顶**：组件返回 `null`，完全不占据任何页面空间。
2. **1 条置顶**：渲染静态单行置顶栏（`h-11` 固定 `44px` 高度），展示范围徽标、截断标题、版块名与回复数，**不显示上一条/下一条/暂停/展开全部冗余按钮**。
3. **2 条及以上置顶**：固定 `44px` 单行高度渲染垂直平滑轮播栏：
   - 默认轮播间隔 `5000ms`；
   - 展示 `1/N` 序号、上一条、下一条、暂停/继续及「查看全部」按钮；
   - 鼠标悬停、键盘聚焦任一控件或用户主动切换时自动暂停；
   - 检测 `prefers-reduced-motion: reduce` 时禁用自动轮播与平移动画，仅保留手动控制；
   - 点击「查看全部」弹出标准弹窗列出全部置顶帖并支持点击直达，不影响主列表高度。

---

## 3. 权限与到期清理

- **全站置顶（`global`）**：仅限管理员（`admin`）设置与取消，版主越权调用接口返回 `403`；
- **版块置顶（`node`）**：管理员与具备对应版块权限的版主均可设置与取消；
- **自动过期**：查询层实时过滤 `pin_expires_at > NOW()`；同时 BullMQ Worker 每 5 分钟执行一次 `discussion.expire_pinned_topics` 扫描，幂等重置已过期置顶标记并广播实时事件。
