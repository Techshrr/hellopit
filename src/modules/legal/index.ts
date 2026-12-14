export { LegalError } from "./errors";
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
