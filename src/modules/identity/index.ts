export const IDENTITY_MODULE = "identity" as const;

export { IdentityError } from "./errors";
export { getIdentityDeps } from "./runtime";
export {
  addEmailDomainAllowlistEntry,
  assertEmailDomainAllowed,
  bootstrapEmailDomainAllowlist,
  evaluateEmailDomainAllowance,
  invalidateEmailAllowlistCache,
  isEmailAllowlistConfigured,
  isEmailDomainAllowed,
  listEmailDomainAllowlist,
  matchDomainAgainstAllowlistRules,
  normalizeEmailDomainForAllowlist,
  removeEmailDomainAllowlistEntry,
  type EmailAllowlistAuditItem,
  type EmailAllowlistDeps,
  type EmailAllowlistRule,
  type EmailAllowanceDecision,
} from "./email-allowlist-service";
export {
  createInviteCode,
  getRegistrationPolicy,
  listInviteCodes,
  REGISTRATION_POLICY_CONFIG_KEY,
  revokeInviteCode,
  setRegistrationPolicy,
  type CreatedInviteCodeResult,
  type InviteCodeItem,
  type RegistrationMode,
  type RegistrationPolicyConfig,
} from "./invite-service";
export {
  changeUsername,
  confirmEmailChange,
  deleteAccount,
  getPublicAuthorsByIds,
  requestEmailChange,
  resolveMentions,
  resolvePublicProfileByUsername,
  type PublicAuthorSummary,
  type PublicProfileResolution,
  type ResolvedMention,
} from "./lifecycle-service";
export {
  getAccountPreferences,
  updateAccountPreferences,
  type AccountPreferences,
  type UpdateAccountPreferencesInput,
} from "./preferences-service";
export {
  getAccountCredentialsSummary,
  handleGitHubOAuthCallback,
  isSessionReauthenticated,
  markSessionReauthenticated,
  reauthenticateWithPassword,
  setAccountPassword,
  startGitHubOAuthFlow,
  unbindGitHubCredential,
  unbindPasswordCredential,
  type AccountCredentialsSummary,
  type GitHubOAuthIntent,
  type IdentityOAuthDeps,
  type OAuthCallbackOutcome,
} from "./oauth-service";
export {
  confirmPasswordReset,
  getSessionContext,
  listActiveSessions,
  loginWithPassword,
  logoutSession,
  registerWithEmail,
  requestPasswordReset,
  resendVerificationEmail,
  resolveViewerAccess,
  revokeOtherSessions,
  revokeSingleSession,
  verifyEmailWithToken,
  type AuthSessionResult,
  type IdentityDeps,
  type LoginInput,
  type RegisterInput,
  type ViewerAccess,
} from "./service";
export type { AuthenticatedContext, PublicSessionUser, SessionInfo } from "./session-store";
export {
  applyAutomaticTrustLevel,
  assertAccountNotMuted,
  banAccountPermanently,
  clearManualTrustLevelOverride,
  getAccountModerationProfile,
  getAccountTrustLevelOverview,
  listAccountsForTrustEvaluation,
  setAccountMuteUntil,
  setAccountModeratorRole,
  setManualTrustLevelOverride,
  type AccountModerationProfile,
  type AccountTrustLevelOverview,
  type ApplyAutomaticTrustLevelResult,
  type PermanentBanResult,
  type TrustEvaluationAccountItem,
} from "./trust-level-service";
export { isValidUsername, USERNAME_REGEX } from "./validators";
