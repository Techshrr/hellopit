import {
  enforceCsrf,
  requireVerifiedMember,
} from "@/app/api/v1/auth/_lib";
import {
  getMerchantVerificationDeps,
  uploadMerchantEvidence,
} from "@/modules/merchant";
import { jsonNoStore } from "@/shared/security";
import { handleMerchantRouteError } from "../../_lib";

export const dynamic = "force-dynamic";

const ALLOWED_TYPES = new Set([
  "business_license",
  "tax_registration",
  "identity_supplement",
  "other",
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const { publicId } = await context.params;
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

  try {
    let evidenceType = "other";
    let bytes: Uint8Array;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const rawType = String(form.get("evidenceType") ?? "other").trim();
      evidenceType = ALLOWED_TYPES.has(rawType) ? rawType : "other";
      const file = form.get("file");
      if (!(file instanceof File)) {
        return jsonNoStore(
          { error: { code: "MISSING_FILE", message: "请通过 file 字段上传认证材料文件" } },
          { status: 400 }
        );
      }
      bytes = new Uint8Array(await file.arrayBuffer());
    } else if (contentType.startsWith("application/json")) {
      const json = (await request.json().catch(() => null)) as {
        evidenceType?: string;
        contentBase64?: string;
      } | null;
      if (!json || typeof json.contentBase64 !== "string") {
        return jsonNoStore(
          { error: { code: "INVALID_PAYLOAD", message: "缺少认证材料内容（contentBase64 或 multipart）" } },
          { status: 400 }
        );
      }
      const rawType = (json.evidenceType ?? "other").trim();
      evidenceType = ALLOWED_TYPES.has(rawType) ? rawType : "other";
      bytes = new Uint8Array(Buffer.from(json.contentBase64, "base64"));
    } else {
      return jsonNoStore(
        {
          error: {
            code: "INVALID_CONTENT_TYPE",
            message: "请求必须使用 multipart/form-data 或 application/json 格式",
          },
        },
        { status: 415 }
      );
    }

    const meta = await uploadMerchantEvidence(getMerchantVerificationDeps(), {
      merchantPublicIdOrSlug: decodeURIComponent(publicId),
      actorAccountId: authRes.auth.accountId,
      evidenceType: evidenceType as
        | "business_license"
        | "tax_registration"
        | "identity_supplement"
        | "other",
      bytes,
    });
    return jsonNoStore({ ok: true, evidence: meta }, { status: 201 });
  } catch (error) {
    return handleMerchantRouteError(error);
  }
}
