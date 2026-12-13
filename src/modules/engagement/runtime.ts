import { systemClock } from "@/shared/clock";
import { getDb } from "@/shared/db";
import type { EngagementDeps } from "./service";

export function getEngagementDeps(): EngagementDeps {
  return {
    db: getDb(),
    clock: systemClock,
  };
}
