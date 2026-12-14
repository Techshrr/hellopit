export { LegalError } from "./errors";
export {
  assertRequiredLegalAcceptances,
  ensureLegalCatalogSeeded,
  getPublicLegalDocumentBySlug,
  isKnownLegalDocType,
  LEGAL_DOCUMENT_CATALOG,
  listPublicLegalDocuments,
  publishLegalDocumentVersion,
  recordLegalAcceptances,
  type LegalAcceptanceType,
  type LegalCatalogEntrySpec,
  type LegalScope,
  type PublishedLegalDocumentView,
} from "./service";
export {
  assertJurisdictionAllowed,
  checkJurisdictionPolicy,
  listJurisdictionPolicies,
  normalizeIsoCountryCode,
  upsertJurisdictionPolicy,
  type AdminJurisdictionPolicyView,
  type JurisdictionAssertionInput,
  type JurisdictionAssertionResult,
  type JurisdictionCapability,
  type JurisdictionRegionDimension,
  type PublicJurisdictionCheckView,
  type UpsertJurisdictionPolicyInput,
} from "./jurisdiction-service";

export const LEGAL_DOCUMENT_TYPES = [
  "terms_of_service",
  "privacy_policy",
  "acceptable_use_policy",
  "merchant_terms",
  "trade_disclaimer",
  "ip_copyright_policy",
  "content_reporting_policy",
  "cookie_policy",
] as const;
export type LegalDocumentType = (typeof LEGAL_DOCUMENT_TYPES)[number];
