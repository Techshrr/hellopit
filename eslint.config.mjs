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
];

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
  files: ["src/app/**/*.ts", "src/app/**/*.tsx", "src/worker/**/*.ts"],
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
];

export default eslintConfig;
