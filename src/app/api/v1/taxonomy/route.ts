import { NextResponse } from "next/server";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const tabSlug = searchParams.get("tab")?.trim() || undefined;
  const db = getDb();

  const [tabs, nodes] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db, { tabSlug }),
  ]);

  return NextResponse.json(
    { tabs, nodes },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      },
    }
  );
}
