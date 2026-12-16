import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const MODULES = [
  "identity",
  "taxonomy",
  "discussion",
  "engagement",
  "notification",
  "moderation",
  "media",
  "search",
  "merchant",
  "marketplace",
  "legal",
  "updater",
];

// 有向无环分层规则（DAG）：禁止下层模块反向同步导入上层模块，破环须走 shared/ports 或 Outbox 事件
const DISALLOWED_LAYER_DEPENDENCIES = {
  identity: [
    "notification",
    "merchant",
    "marketplace",
    "discussion",
    "engagement",
    "moderation",
    "search",
  ],
  taxonomy: [
    "identity",
    "discussion",
    "engagement",
    "notification",
    "moderation",
    "media",
    "search",
    "merchant",
    "marketplace",
    "legal",
  ],
  legal: ["merchant", "marketplace", "discussion", "notification", "updater"],
  merchant: ["discussion", "marketplace", "notification", "updater"],
  discussion: ["marketplace", "updater"],
  engagement: ["updater"],
  notification: ["updater"],
  moderation: ["updater"],
  media: ["updater"],
  search: ["updater"],
  marketplace: ["updater"],
};

function createModuleBoundaryRules() {
  return MODULES.map((currentModule) => {
    const otherModules = MODULES.filter((m) => m !== currentModule);
    const patterns = otherModules.flatMap((other) => [
      {
        group: [`@/modules/${other}/*`, `@/modules/${other}/**`],
        message: `模块 "${currentModule}" 禁止绕过公开入口导入 "${other}" 的内部文件；请仅通过 "@/modules/${other}" 导入公开 Service。`,
      },
      {
        group: [`../${other}`, `../${other}/*`, `../${other}/**`, `../../modules/${other}/*`, `../../modules/${other}/**`],
        message: `模块 "${currentModule}" 禁止通过相对路径访问 "${other}"；请仅通过 "@/modules/${other}" 导入公开 Service。`,
      },
    ]);

    const disallowedTargets = DISALLOWED_LAYER_DEPENDENCIES[currentModule] ?? [];
    for (const target of disallowedTargets) {
      patterns.push({
        group: [`@/modules/${target}`, `../${target}`],
        message: `模块 "${currentModule}" 禁止反向同步依赖上层或同级禁止模块 "${target}"（遵守 11 模块 DAG 分层，破环请使用 shared 端口或 Outbox 事件）。`,
      });
    }

    patterns.push({
      group: ["@/shared/db/schema", "**/shared/db/schema"],
      message: `模块 "${currentModule}" 禁止直接导入聚合 Schema；请仅操作本模块独占 Schema。`,
    });

    return {
      files: [`src/modules/${currentModule}/**/*.ts`, `src/modules/${currentModule}/**/*.tsx`],
      rules: {
        "no-restricted-imports": ["error", { patterns }],
      },
    };
  });
}

const appBoundaryRules = {
  files: ["src/app/**/*.ts", "src/app/**/*.tsx", "src/worker/**/*.ts", "src/updater/**/*.ts"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: [
              "@/modules/*/*",
              "@/modules/*/**",
              "**/modules/*/*",
              "**/modules/*/**",
            ],
            message: "应用层与 Worker 禁止绕过模块公开入口，请仅从 \"@/modules/<module>\" 导入。",
          },
          {
            group: ["@/shared/db/schema", "**/shared/db/schema"],
            message: "应用层与 Worker 禁止直接访问聚合 Drizzle Schema，请通过对应模块公开 Service 交互。",
          },
        ],
      },
    ],
  },
};

const uiPrimitivesBoundaryRules = {
  files: ["src/design-system/**/*.ts", "src/design-system/**/*.tsx", "src/components/ui/**/*.ts", "src/components/ui/**/*.tsx"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: ["@/modules/*", "@/modules/**", "**/modules/*"],
            message: "Design System 与 UI 基础原语层严禁依赖具体业务模块，请保持领域无关并由业务组件层组合使用。",
          },
          {
            group: ["@/shared/db/*", "@/shared/db/**"],
            message: "UI 基础原语层严禁直接访问数据库基础设施。",
          },
          {
            group: ["@/components/business/*", "@/components/business/**"],
            message: "UI 基础原语层严禁反向导入业务组件层。",
          },
        ],
      },
    ],
  },
};

const eslintConfig = [
  {
    ignores: [
      ".next/**",
      "dist/**",
      "node_modules/**",
      "coverage/**",
      "drizzle/**",
      "next-env.d.ts",
    ],
  },
  ...nextVitals,
  ...nextTs,
  ...createModuleBoundaryRules(),
  appBoundaryRules,
  uiPrimitivesBoundaryRules,
];

export default eslintConfig;
