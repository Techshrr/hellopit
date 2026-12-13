import { z } from "zod";
import {
  createTopic,
  DiscussionError,
  getDiscussionDeps,
  listTopics,
  type TopicSortMode,
} from "@/modules/discussion";
import { listIgnoredTopicIds } from "@/modules/engagement";
import { getIdentityDeps, resolveViewerAccess } from "@/modules/identity";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";
import {
  enforceCsrf,
  parseJsonBody,
  readSessionTokenFromRequest,
  requireVerifiedMember,
} from "../auth/_lib";

export const dynamic = "force-dynamic";

const createTopicSchema = z.object({
  nodeSlug: z.string().min(1, "请选择目标 Node"),
  title: z.string().min(1, "请输入标题").max(160),
  bodyMarkdown: z.string().min(1, "请输入正文内容").max(50_000),
  mediaAssetPublicIds: z.array(z.string().min(1)).max(20).optional(),
});

function parseSortParam(raw: string | null): TopicSortMode {
  if (raw === "latest" || raw === "hot") {
    return raw;
  }
  return "active";
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sort = parseSortParam(searchParams.get("sort"));
  const tabSlug = searchParams.get("tab")?.trim() || undefined;
  const nodeSlug = searchParams.get("node")?.trim() || undefined;
  const page = Number(searchParams.get("page") ?? "1") || 1;
  const pageSize = Number(searchParams.get("pageSize") ?? "25") || 25;

  const db = getDb();
  const rawToken = readSessionTokenFromRequest(request);
  const access = rawToken
    ? await resolveViewerAccess(getIdentityDeps(), rawToken)
    : ({ state: "anonymous" } as const);
  const excludeTopicIds =
    access.state === "verified"
      ? await listIgnoredTopicIds(db, access.auth.accountId)
      : undefined;

  const data = await listTopics(db, {
    sort,
    tabSlug,
    nodeSlug,
    excludeTopicIds,
    page,
    pageSize,
  });

  return jsonNoStore(data, { status: 200 });
}

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, createTopicSchema);
  if ("response" in parsed) return parsed.response;

  try {
    const topic = await createTopic(getDiscussionDeps(), {
      authorAccountId: authRes.auth.accountId,
      authorTrustLevel: authRes.auth.user.trustLevel,
      nodeSlug: parsed.data.nodeSlug,
      title: parsed.data.title,
      bodyMarkdown: parsed.data.bodyMarkdown,
      mediaAssetPublicIds: parsed.data.mediaAssetPublicIds,
    });

    return jsonNoStore({ topic }, { status: 201 });
  } catch (error) {
    if (error instanceof DiscussionError) {
      return jsonNoStore(
        { error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "发布 Topic 失败，请稍后重试" } },
      { status: 500 }
    );
  }
}
