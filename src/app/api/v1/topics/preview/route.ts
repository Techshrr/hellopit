import { z } from "zod";
import { renderSafeMarkdown } from "@/modules/discussion";
import { getEnv } from "@/shared/env";
import { jsonNoStore } from "@/shared/security";
import { enforceCsrf, parseJsonBody, requireVerifiedMember } from "../../auth/_lib";

export const dynamic = "force-dynamic";

const previewSchema = z.object({
  markdown: z.string().max(50_000),
});

export async function POST(request: Request) {
  const csrfError = enforceCsrf(request);
  if (csrfError) return csrfError;

  const authRes = await requireVerifiedMember(request);
  if ("response" in authRes) return authRes.response;

  const parsed = await parseJsonBody(request, previewSchema);
  if ("response" in parsed) return parsed.response;

  const env = getEnv();
  const rendered = renderSafeMarkdown(parsed.data.markdown, {
    appOrigin: env.APP_URL,
    mediaOrigin: env.MEDIA_PUBLIC_BASE_URL,
  });

  return jsonNoStore(
    {
      html: rendered.html,
      externalLinkCount: rendered.externalLinkCount,
    },
    { status: 200 }
  );
}
