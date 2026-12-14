import { z } from "zod";

import {

  enforceCsrf,

  parseJsonBody,

  requireVerifiedMember,

} from "@/app/api/v1/auth/_lib";

import {

  createReport,

  getModerationDb,

  listReports,

} from "@/modules/moderation";

import { jsonNoStore } from "@/shared/security";

import { handleModerationRouteError } from "../_lib";


export const dynamic = "force-dynamic";


const createReportSchema = z.object({

  targetType: z.enum(["topic", "reply"]),

  targetPublicId: z.string().trim().min(1).max(32),

  reason: z.string().trim().min(2).max(500),

});



export async function GET(request: Request) {

  const authRes = await requireVerifiedMember(request);

  if ("response" in authRes) return authRes.response;



  const { searchParams } = new URL(request.url);

  const rawStatus = searchParams.get("status")?.trim();

  const status =

    rawStatus === "pending" ||

    rawStatus === "under_review" ||

    rawStatus === "needs_info" ||

    rawStatus === "resolved" ||

    rawStatus === "dismissed"

      ? rawStatus

      : undefined;



  try {

    const items = await listReports(

      getModerationDb(),

      {

        accountId: authRes.auth.accountId,

        role: authRes.auth.user.role,

      },

      { status }

    );

    return jsonNoStore({ items }, { status: 200 });

  } catch (error) {

    return handleModerationRouteError(error);

  }

}



export async function POST(request: Request) {

  const csrfError = enforceCsrf(request);

  if (csrfError) return csrfError;



  const authRes = await requireVerifiedMember(request);

  if ("response" in authRes) return authRes.response;



  const parsed = await parseJsonBody(request, createReportSchema);

  if ("response" in parsed) return parsed.response;



  try {

    const created = await createReport(getModerationDb(), {

      reporterAccountId: authRes.auth.accountId,

      targetType: parsed.data.targetType,

      targetPublicId: parsed.data.targetPublicId,

      reason: parsed.data.reason,

    });

    return jsonNoStore({ report: created }, { status: 201 });

  } catch (error) {

    return handleModerationRouteError(error);

  }

}
