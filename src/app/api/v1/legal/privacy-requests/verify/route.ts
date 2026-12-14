import { z } from "zod";
import { enforceCsrf, parseJsonBody } from "@/app/api/v1/auth/_lib";
import { handleLegalRouteError } from "@/app/api/v1/legal/_lib";
import {
  getLegalPrivacyDeps,
  verifyPublicPrivacyRequestToken,
} from "@/modules/legal";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const verifySchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const parsed = await parseJsonBody(request, verifySchema);
  if ("response" in parsed) return parsed.response;

  try {
    const result = await verifyPublicPrivacyRequestToken(
      getLegalPrivacyDeps(),
      parsed.data.token
    );
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleLegalRouteError(error);
  }
}
