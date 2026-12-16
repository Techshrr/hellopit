# HelloPit Agent Engineering & Domain Rules

## 1. Architecture & Module Boundaries
- 12-module Modular Monolith (`identity`, `taxonomy`, `media`, `discussion`, `engagement`, `notification`, `search`, `legal`, `merchant`, `marketplace`, `moderation`, `updater`), strictly enforced by the ESLint module DAG in `eslint.config.mjs`.
- `src/app/**` and `src/worker/**` may ONLY import modules through their public `@/modules/<module>` barrel (`index.ts`), never internal sub-files.
- `src/design-system/**` and `src/components/ui/**` are protected by `uiPrimitivesBoundaryRules` and MUST NOT import `@/modules/*`, `@/shared/db/*`, or `@/components/business/*`.
- Shared real-time SSE infrastructure resides in `@/shared/realtime`; database mutations publish post-commit events asynchronously without rolling back DB transactions on Redis outages.

## 2. Product Language, UI & Design System 2.0
- Follow [docs/design-system/DESIGN-SYSTEM-2.0.md](docs/design-system/DESIGN-SYSTEM-2.0.md), [docs/design-system/TYPOGRAPHY-AND-FORMS.md](docs/design-system/TYPOGRAPHY-AND-FORMS.md), and [docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md](docs/design-system/PRODUCT-LANGUAGE-GUIDELINES.md).
- Phase 1 of HelloPit V2 keeps the user- and admin-facing UI strictly in Simplified Chinese (`zh-CN`), using `分类 → 版块 → 帖子 → 回复` terminology and never exposing raw internal enums or developer identifiers (`TL*`, `under_review`, `Node`, `Topic`, etc.).
- Real-time community/thread updates use `/api/v1/stream/community` + `/api/v1/notifications/stream` with shared client `useRealtimeStream` and must preserve user input drafts (`TopicThreadClient` MUST NOT call `router.refresh()` when loading new replies).

## 3. Issue Tracker & Domain Baseline
- Issues and specs are tracked in GitHub Issues (`Techshrr/hellopit`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.
- Single-context domain baseline (`GLOSSARY.md` and `docs/adr/0001`–`0015`). See `docs/agents/domain.md`.
