import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import {

  getModerationDb,

  moderateMoveTopicNode,

  moderateTopicFlag,

} from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleModerationRouteError } from "../../_lib";


export const dynamic = "force-dynamic";


const topicActionSchema = z.object({

  action: z.enum(["pin", "unpin", "sink", "unsink", "lock", "unlock", "move"]),

  targetNodeSlug: z.string().trim().min(1).max(64).optional(),

  reason: z.string().trim().min(1).max(500),

});



export async function POST(

  request: Request,

  context: { params: Promise<{ publicId: string }> }

) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const authRes = await requireVerifiedMember(request);

  if ("response" in authRes) return authRes.response;



  const parsed = await parseJsonBody(request, topicActionSchema);

  if ("response" in parsed) return parsed.response;



  const { publicId } = await context.params;

  const topicPublicId = decodeURIComponent(publicId);

  const actor = {

    accountId: authRes.auth.accountId,

    role: authRes.auth.user.role,

  };



  try {

    if (parsed.data.action === "move") {

      if (!parsed.data.targetNodeSlug) {

        return jsonNoStore(

          { error: { code: "TARGET_NODE_REQUIRED", message: "移动节点必须指定 targetNodeSlug" } },

          { status: 400 }

        );

      }

      const moved = await moderateMoveTopicNode(getModerationDb(), actor, {

        topicPublicId,

        targetNodeSlug: parsed.data.targetNodeSlug,

        reason: parsed.data.reason,

      });

      return jsonNoStore({ ok: true, moved }, { status: 200 });

    }



    const res = await moderateTopicFlag(getModerationDb(), actor, {

      topicPublicId,

      action: parsed.data.action,

      reason: parsed.data.reason,

    });

    return jsonNoStore(res, { status: 200 });

  } catch (error) {

    return handleModerationRouteError(error);

  }

}
