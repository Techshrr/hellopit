import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import type { SearchDeps } from "./service";

export function getSearchDeps(): SearchDeps {
  return {
    db: getDb(),
    tsConfig: getEnv().SEARCH_PG_TS_CONFIG,
  };
}
