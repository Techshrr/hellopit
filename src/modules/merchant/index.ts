export { MerchantError } from "./errors";
export {
  buildNaturalPersonFingerprintSet,
  computeNaturalPersonHmacDigest,
  getDefaultMerchantHmacKeyConfig,
  normalizeIdentityDocType,
  normalizeIdentityDocumentNumber,
  type MerchantHmacKeyConfig,
} from "./identity-hmac";
export { getMerchantDeps } from "./runtime";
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
