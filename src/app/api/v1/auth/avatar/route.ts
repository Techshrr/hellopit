import {
  AVATAR_MAX_BYTES,
  deleteAccountAvatar,
  getIdentityDeps,
  IdentityError,
  uploadAccountAvatar,
} from "@/modules/identity";
import { jsonNoStore } from "@/shared/security";
import { enforceCsrf, requireVerifiedMember } from "../_lib";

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
      { error: { code: "INVALID_MULTIPART", message: "请使用表单上传头像图片" } },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return jsonNoStore(
      { error: { code: "MISSING_FILE", message: "请选择要上传的头像图片" } },
      { status: 400 }
    );
  }
  if (file.size === 0 || file.size > AVATAR_MAX_BYTES) {
    return jsonNoStore(
      { error: { code: "AVATAR_TOO_LARGE", message: "头像图片大小须在 1 字节至 2 MB 之间" } },
      { status: 400 }
    );
  }

  try {
    const buffer = new Uint8Array(await file.arrayBuffer());
    const result = await uploadAccountAvatar(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
      accountPublicId: authRes.auth.user.publicId,
      buffer,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    if (error instanceof IdentityError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "头像上传失败，请稍后重试" } },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const csrfError = enforceCsrf(request, { requireJsonContentType: false });
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  try {
    const result = await deleteAccountAvatar(getIdentityDeps(), {
      accountId: authRes.auth.accountId,
    });
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    if (error instanceof IdentityError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "恢复默认头像失败，请稍后重试" } },
      { status: 500 }
    );
  }
}
