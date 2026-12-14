import { z } from "zod";
import {
  applyUnsubscribeToken,
  inspectUnsubscribeTokenReadOnly,
  NotificationError,
  type UnsubscribeSource,
} from "@/modules/notification";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

const jsonUnsubscribeSchema = z.object({
  token: z.string().min(1),
  source: z.enum(["web_confirm", "one_click_rfc8058"]).optional(),
});

function handleUnsubscribeError(error: unknown) {
  if (error instanceof NotificationError) {
    return jsonNoStore(
      { error: { code: error.code, message: error.message } },
      { status: error.status }
    );
  }
  return jsonNoStore(
    { error: { code: "INTERNAL_ERROR", message: "退订处理失败，请稍后重试" } },
    { status: 500 }
  );
}

/**
 * GET /api/v1/notifications/email/unsubscribe?token=...
 * 严格只读：仅验证并展示待退订分类摘要，严禁修改任何偏好数据（防邮件扫描器预抓取误触退订）。
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawToken = searchParams.get("token") ?? "";

  try {
    const info = await inspectUnsubscribeTokenReadOnly(getDb(), rawToken);
    return jsonNoStore(
      {
        valid: true,
        category: info.category,
        alreadyUnsubscribed: info.alreadyUnsubscribed,
        expiresAt: info.expiresAt,
      },
      { status: 200 }
    );
  } catch (error) {
    return handleUnsubscribeError(error);
  }
}

/**
 * POST /api/v1/notifications/email/unsubscribe
 * 免登单向退订执行：
 * - 兼容页面确认提交 (`application/json` -> `web_confirm`)；
 * - 兼容 RFC 8058 MUA 一键退订 (`application/x-www-form-urlencoded` 含 `List-Unsubscribe=One-Click`)。
 * 依赖高熵不透明 Token 鉴权并支持重复 POST 幂等确认。
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const queryToken = url.searchParams.get("token") ?? "";
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

  let rawToken = queryToken;
  let source: UnsubscribeSource = "web_confirm";

  try {
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const formRaw = await request.text();
      const params = new URLSearchParams(formRaw);
      const listUnsub = params.get("List-Unsubscribe");
      if (listUnsub !== "One-Click") {
        return jsonNoStore(
          {
            error: {
              code: "INVALID_RFC8058_PAYLOAD",
              message: "RFC 8058 一键退订必须携带 List-Unsubscribe=One-Click",
            },
          },
          { status: 400 }
        );
      }
      rawToken = params.get("token")?.trim() || queryToken;
      source = "one_click_rfc8058";
    } else if (contentType.includes("application/json")) {
      const rawJson = await request.json();
      const parsed = jsonUnsubscribeSchema.safeParse(rawJson);
      if (!parsed.success) {
        return jsonNoStore(
          {
            error: {
              code: "INVALID_OR_EXPIRED_UNSUBSCRIBE_TOKEN",
              message: "退订链接无效或已过期，请登录后前往邮件偏好中心管理通知设置",
            },
          },
          { status: 400 }
        );
      }
      rawToken = parsed.data.token;
      source = parsed.data.source ?? "web_confirm";
    } else if (!queryToken) {
      return jsonNoStore(
        {
          error: {
            code: "UNSUPPORTED_MEDIA_TYPE",
            message: "请使用 JSON 或 RFC 8058 application/x-www-form-urlencoded 提交退订请求",
          },
        },
        { status: 400 }
      );
    }

    const result = await applyUnsubscribeToken(
      { db: getDb() },
      { rawToken, source }
    );
    return jsonNoStore({ ok: true, ...result }, { status: 200 });
  } catch (error) {
    return handleUnsubscribeError(error);
  }
}
