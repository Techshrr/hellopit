export const IDENTITY_MODULE = "identity" as const;

export { IdentityError } from "./errors";
export { getIdentityDeps } from "./runtime";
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
export { isValidUsername, USERNAME_REGEX } from "./validators";
