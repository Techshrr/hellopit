import { z } from "zod";
import {
  createReply,
  DiscussionError,
  getDiscussionDeps,
  listTopicReplies,
} from "@/modules/discussion";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  parseJsonBody,
  requireVerifiedMember,
} from "../../../auth/_lib";
import { enforceLegalAcceptanceGate } from "../../../legal/_lib";

export const dynamic = "force-dynamic";

const createReplySchema = z.object({
  bodyMarkdown: z.string().min(1, "请输入回复内容").max(20_000),
  mediaAssetPublicIds: z.array(z.string().min(1)).max(10).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const { publicId } = await context.params;
  const { searchParams } = new URL(request.url);
  const page = Number(searchParams.get("page") ?? "1") || 1;
  const defaultPageSize = getEnv().REPLY_PAGE_SIZE;
  const pageSize = Number(searchParams.get("pageSize") ?? String(defaultPageSize)) || defaultPageSize;

  try {
    const result = await listTopicReplies(getDb(), {
      topicPublicId: decodeURIComponent(publicId),
      page,
      pageSize,
    });
    return jsonNoStore(result, { status: 200 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "获取回复列表失败" } },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const legalError = await enforceLegalAcceptanceGate(
    authRes.auth.accountId,
    "community_write"
  );
  if (legalError) return legalError;

  const parsed = await parseJsonBody(request, createReplySchema);
  if ("response" in parsed) return parsed.response;

  const { publicId } = await context.params;

  try {
    const result = await createReply(getDiscussionDeps(), {
      topicPublicId: decodeURIComponent(publicId),
      authorAccountId: authRes.auth.accountId,
      authorTrustLevel: authRes.auth.user.trustLevel,
      bodyMarkdown: parsed.data.bodyMarkdown,
      mediaAssetPublicIds: parsed.data.mediaAssetPublicIds,
    });

    return jsonNoStore(result, { status: 201 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "发布回复失败，请稍后重试" } },
      { status: 500 }
    );
  }
}
