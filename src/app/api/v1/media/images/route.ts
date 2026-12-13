import { getMediaDeps, MediaError, uploadImageAsset } from "@/modules/media";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  extractRequestMeta,
  requireVerifiedMember,
} from "../../auth/_lib";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonNoStore(
      { error: { code: "INVALID_MULTIPART", message: "请求必须为合法的 multipart/form-data 表单" } },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
    return jsonNoStore(
      { error: { code: "MISSING_FILE", message: "缺少待上传的图片文件字段 file" } },
      { status: 400 }
    );
  }

  const meta = extractRequestMeta(request);

  try {
    const buffer = new Uint8Array(await file.arrayBuffer());
    const asset = await uploadImageAsset(getMediaDeps(), {
      uploaderAccountId: authRes.auth.accountId,
      buffer,
      remoteIp: meta.remoteIp,
    });
    return jsonNoStore({ asset }, { status: 201 });
  } catch (error) {
    if (error instanceof MediaError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "图片处理或上传失败，请稍后重试" } },
      { status: 500 }
    );
  }
}
