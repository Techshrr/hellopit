import { getBrandAssetBinary, isBrandAssetSlot } from "@/shared/branding";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slot: string }> }
) {
  const { slot } = await context.params;
  if (!isBrandAssetSlot(slot)) {
    return new Response("Not Found", { status: 404 });
  }

  const binary = await getBrandAssetBinary(getDb(), slot);
  if (!binary) {
    return new Response("Not Found", { status: 404 });
  }

  const etag = `"${binary.version}"`;
  const ifNoneMatch = request.headers.get("if-none-match");
  const reqUrl = new URL(request.url);
  const queryVersion = reqUrl.searchParams.get("v");
  const cacheControl =
    queryVersion && queryVersion === binary.version
      ? "public, max-age=31536000, immutable"
      : "public, max-age=60, must-revalidate";

  const securityHeaders = {
    "Content-Type": binary.contentType,
    "Cache-Control": cacheControl,
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
  };

  if (ifNoneMatch === etag) {
    return new Response(null, { status: 304, headers: securityHeaders });
  }

  return new Response(Buffer.from(binary.buffer), {
    status: 200,
    headers: securityHeaders,
  });
}
