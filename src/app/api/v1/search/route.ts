import { searchPublicVerifiedMerchants } from "@/modules/merchant";
import { getSearchDeps, searchPublicContent, type SearchDocType } from "@/modules/search";
import { getDb } from "@/shared/db";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : undefined;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() ?? "";
  const nodeSlug = searchParams.get("node")?.trim() || undefined;
  const author = searchParams.get("author")?.trim() || undefined;
  const rawType = searchParams.get("type")?.trim();
  const docType: SearchDocType | undefined =
    rawType === "topic" || rawType === "reply" ? rawType : undefined;
  const topicType = searchParams.get("topicType")?.trim() || undefined;
  const tradeKind = searchParams.get("tradeKind")?.trim() || undefined;
  const tradeStatus = searchParams.get("tradeStatus")?.trim() || undefined;
  const page = parsePositiveInt(searchParams.get("page")) ?? 1;
  const pageSize = Math.min(50, parsePositiveInt(searchParams.get("pageSize")) ?? 20);

  const [result, merchants] = await Promise.all([
    searchPublicContent(getSearchDeps(), {
      q,
      nodeSlug,
      author,
      docType,
      topicType,
      tradeKind,
      tradeStatus,
      page,
      pageSize,
    }),
    q ? searchPublicVerifiedMerchants(getDb(), q, 10) : Promise.resolve([]),
  ]);

  return jsonNoStore({ ...result, merchants }, { status: 200 });
}
