import { validateI18nCatalogs } from "../src/shared/i18n";

const result = validateI18nCatalogs();

console.log(
  `[i18n:check] zh-CN base keys: ${result.totalBaseKeys}, en translated: ${result.enCoveredKeys}, fallback to zh-CN: ${result.fallbackKeys.length}`
);

if (!result.valid) {
  for (const err of result.errors) {
    console.error(`[i18n:check] ERROR: ${err}`);
  }
  process.exit(1);
}

console.log("[i18n:check] OK");
