export const UPDATER_MODULE = "updater" as const;

export { UpdaterError } from "./errors";
export {
  BUILTIN_TRUSTED_UPDATE_PUBLIC_KEYS,
  compareSemver,
  normalizeCanonicalJsonValue,
  parseSemver,
  resolveTrustedPublicKeys,
  serializeManifestForSigning,
  sha256Hex,
  signedUpdateManifestSchema,
  UPDATE_CHECK_JOB_NAME,
  verifySignedManifest,
  type ParsedSemver,
  type SignedUpdateManifest,
  type UnsignedUpdateManifest,
} from "./manifest";
export { getUpdaterDeps, type UpdaterDeps } from "./runtime";
export {
  checkForUpdates,
  claimNextQueuedUpdateRun,
  ensureUpdateSettingsRow,
  findInterruptedUpdateRuns,
  getMaintenanceState,
  getUpdateOverview,
  requestSystemUpdate,
  runUpdatePreflight,
  setMaintenanceState,
  transitionUpdateRunState,
  updateChannelSettings,
  type UpdateOverview,
  type UpdatePreflightReport,
  type UpdateRunSummaryView,
} from "./service";
export type {
  SystemMaintenanceStateRow,
  SystemUpdateRunRow,
  SystemUpdateSettingsRow,
  UpdateChannel,
  UpdateRunStatus,
  UpdateStepLogEntry,
} from "./schema";
