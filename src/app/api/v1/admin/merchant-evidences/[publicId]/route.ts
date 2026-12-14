import { NextResponse } from "next/server";
import { requireVerifiedAdmin } from "@/app/api/v1/admin/_lib";
import { handleMerchantRouteError } from "@/app/api/v1/merchants/_lib";
import {
  adminReadMerchantEvidence,
  getMerchantVerificationDeps,
} from "@/modules/merchant";
import { NO_STORE_HEADERS } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const guard = await requireVerifiedAdmin(request);
  if ("response" in guard) return guard.response;

  const { searchParams } = new URL(request.url);
  const reason = searchParams.get("reason") ?? "";
  const { publicId } = await context.params;

  try {
    const evidence = await adminReadMerchantEvidence(
      getMerchantVerificationDeps(),
      {
        evidencePublicId: decodeURIComponent(publicId),
        adminAccountId: guard.actor.accountId,
        reason,
      }
    );

    return new NextResponse(Buffer.from(evidence.bytes), {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        "Content-Type": evidence.mimeType,
        "Content-Disposition": `inline; filename="evidence-${evidence.publicId}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
