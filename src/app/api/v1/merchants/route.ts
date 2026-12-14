import { z } from "zod";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import {
  createMerchantDraft,
  getMerchantDeps,
  listMyMerchants,
} from "@/modules/merchant";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "./_lib";

export const dynamic = "force-dynamic";

const createMerchantSchema = z.object({
  merchantType: z.enum(["individual", "business"]),
  displayName: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(3).max(63),
  bio: z.string().max(2000).optional(),
  registrationCountryCode: z.string().trim().max(2).nullable().optional(),
  operatingCountryCode: z.string().trim().max(2).nullable().optional(),
  legalName: z.string().max(160).optional(),
  identityCountryCode: z.string().trim().max(2).nullable().optional(),
  identityDocType: z.string().trim().max(32).nullable().optional(),
  identityNumber: z.string().trim().max(80).nullable().optional(),
  providerName: z.string().trim().max(64).nullable().optional(),
  providerSubjectToken: z.string().trim().max(160).nullable().optional(),
  providerReferenceId: z.string().trim().max(160).nullable().optional(),
});

export async function GET(request: Request) {
  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  try {
    const merchants = await listMyMerchants(getDb(), authRes.auth.accountId);
    return jsonNoStore({ merchants }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, createMerchantSchema);
  if ("response" in parsed) return parsed.response;

  const ipCountryHint = request.headers.get("cf-ipcountry") ?? request.headers.get("x-country-code");

  try {
    const merchant = await createMerchantDraft(getMerchantDeps(), {
      accountId: authRes.auth.accountId,
      merchantType: parsed.data.merchantType,
      displayName: parsed.data.displayName,
      slug: parsed.data.slug,
      bio: parsed.data.bio,
      registrationCountryCode: parsed.data.registrationCountryCode ?? null,
      operatingCountryCode: parsed.data.operatingCountryCode ?? null,
      legalName: parsed.data.legalName,
      auxiliaryIpCountryCode: ipCountryHint,
      identityCountryCode: parsed.data.identityCountryCode ?? null,
      identityDocType: parsed.data.identityDocType ?? null,
      identityNumber: parsed.data.identityNumber ?? null,
      providerName: parsed.data.providerName ?? null,
      providerSubjectToken: parsed.data.providerSubjectToken ?? null,
      providerReferenceId: parsed.data.providerReferenceId ?? null,
    });
    return jsonNoStore({ ok: true, merchant }, { status: 201 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
