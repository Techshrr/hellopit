import { getPublicAccountAvatarBinary } from "@/modules/identity";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ publicId: string }> }
) {
  const { publicId } = await context.params;
  const decodedId = decodeURIComponent(publicId).trim();
  if (!decodedId || decodedId.length > 16) {
    return new Response("Not Found", { status: 404 });
  }

  const binary = await getPublicAccountAvatarBinary(getDb(), decodedId);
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

  const headers = {
    "Content-Type": binary.contentType,
    "Cache-Control": cacheControl,
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
  };

  if (ifNoneMatch === etag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(Buffer.from(binary.buffer), {
    status: 200,
    headers,
  });
}
