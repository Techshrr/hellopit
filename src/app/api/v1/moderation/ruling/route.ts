import { getModerationDb, listPublicRulings } from "@/modules/moderation";
import { jsonNoStore } from "@/shared/security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action") ?? undefined;
  const page = Number(searchParams.get("page") ?? "1") || 1;
  const pageSize = Number(searchParams.get("pageSize") ?? "20") || 20;

  try {
    const result = await listPublicRulings(getModerationDb(), {
      action,
      page,
      pageSize,
    });
    return jsonNoStore(result, { status: 200 });
  } catch {
    return jsonNoStore(
      { error: { code: "INTERNAL_ERROR", message: "读取处罚公示记录失败，请稍后重试" } },
      { status: 500 }
    );
  }
}
