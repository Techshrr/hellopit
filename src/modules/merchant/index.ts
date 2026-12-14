export { MerchantError } from "./errors";
export {
  buildNaturalPersonFingerprintSet,
  computeNaturalPersonHmacDigest,
  getDefaultMerchantHmacKeyConfig,
  normalizeIdentityDocType,
  normalizeIdentityDocumentNumber,
  type MerchantHmacKeyConfig,
} from "./identity-hmac";
export {
  getMerchantDeps,
  getMerchantVerificationDeps,
} from "./runtime";
export {
  createPrivateEvidenceStorageAdapter,
  decryptEvidenceBytes,
  detectAllowedEvidenceMimeType,
  encryptEvidenceBytes,
  getSharedPrivateFakeEvidenceStorage,
} from "./evidence-storage";
export {
  adminListMerchantApplications,
  adminReadMerchantEvidence,
  adminReviewMerchantApplication,
  adminSetMerchantOperatingStatus,
  MERCHANT_EVIDENCE_PURGE_JOB_NAME,
  MERCHANT_EXPIRE_SCAN_JOB_NAME,
  MERCHANT_EXPIRING_SCAN_JOB_NAME,
  runMerchantEvidenceRetentionPurge,
  runMerchantVerificationExpiringReminders,
  runMerchantVerificationExpiryScan,
  submitMerchantApplication,
  uploadMerchantEvidence,
  withdrawMerchantVerification,
  type MerchantApplicationStatus,
  type MerchantApplicationView,
  type MerchantEvidenceMetaView,
  type MerchantVerificationDecision,
  type MerchantVerificationDeps,
} from "./verification-service";
export {
  acceptMerchantMemberInvite,
  acceptOwnershipTransfer,
  adminRecoverLastMerchantOwner,
  assertMerchantRole,
  assertMerchantTradeAccess,
  assertNoSoleOwnedBusinessMerchant,
  createMerchantDraft,
  getActiveMembership,
  getMerchantByPublicIdOrSlug,
  initiateOwnershipTransfer,
  inviteMerchantMember,
  listAllActiveMerchantIdsForAccount,
  listMerchantMembers,
  listMyMerchants,
  revokeMerchantMember,
  updateMerchantMemberRole,
  updateMerchantPublicProfile,
  type BusinessMerchantRole,
  type CreateMerchantDraftInput,
  type MerchantDeps,
  type MerchantMemberView,
  type MerchantOperatingStatus,
  type MerchantSummaryView,
  type MerchantType,
} from "./service";

export const MERCHANT_OPERATING_STATUSES = [
  "pending_verification",
  "verified",
  "expired",
  "withdrawn",
  "suspended",
] as const;
