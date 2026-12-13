import { eq } from "drizzle-orm";
import type { Database } from "@/shared/db";
import { ModerationError } from "./errors";
import { nodeModerators } from "./schema";

export interface ModerationActor {
  accountId: number;
  role: string;
}

export function assertStaffRole(actor: ModerationActor): "moderator" | "admin" {
  if (actor.role === "admin") return "admin";
  if (actor.role === "moderator") return "moderator";
  throw new ModerationError("FORBIDDEN", 403, "仅 Moderator 或 Admin 可执行治理操作");
}

export function assertAdminRole(actor: ModerationActor): void {
  if (actor.role !== "admin") {
    throw new ModerationError("ADMIN_REQUIRED", 403, "仅 Admin 可执行该管理操作");
  }
}

export async function getModeratorNodeScopes(
  db: Pick<Database, "select">,
  accountId: number
): Promise<number[] | null> {
  const rows = await db
    .select({ nodeId: nodeModerators.nodeId })
    .from(nodeModerators)
    .where(eq(nodeModerators.accountId, accountId));
  if (rows.length === 0) {
    return null;
  }
  return rows.map((r) => r.nodeId);
}

/**
 * 节点级权限守卫：
 * - Admin 具备全站治理权限；
 * - 若 Moderator 在 node_moderators 中绑定了节点授权范围，则严禁跨 Node 越权治理。
 */
export async function assertCanModerateNode(
  db: Pick<Database, "select">,
  actor: ModerationActor,
  nodeId: number
): Promise<"moderator" | "admin"> {
  const staffRole = assertStaffRole(actor);
  if (staffRole === "admin") {
    return "admin";
  }

  const scopes = await getModeratorNodeScopes(db, actor.accountId);
  if (scopes !== null && !scopes.includes(nodeId)) {
    throw new ModerationError(
      "MODERATOR_SCOPE_FORBIDDEN",
      403,
      "节点级 Moderator 无权处置非授权 Node 下的内容"
    );
  }
  return "moderator";
}

/**
 * 账号处置权限守卫：Moderator 严禁禁言或处置 Admin 及其他 Moderator。
 */
export function assertCanModerateAccount(
  actor: ModerationActor,
  targetRole: string,
  targetAccountId: number
): "moderator" | "admin" {
  const staffRole = assertStaffRole(actor);
  if (actor.accountId === targetAccountId) {
    throw new ModerationError("CANNOT_MODERATE_SELF", 400, "不能对自己执行治理处罚");
  }
  if (staffRole === "moderator" && (targetRole === "admin" || targetRole === "moderator")) {
    throw new ModerationError(
      "CANNOT_MODERATE_PRIVILEGED_ROLE",
      403,
      "Moderator 无权对 Admin 或其他 Moderator 执行处置"
    );
  }
  if (staffRole === "admin" && targetRole === "admin") {
    throw new ModerationError(
      "CANNOT_MODERATE_PRIVILEGED_ROLE",
      403,
      "禁止通过该接口处置其他 Admin 账户"
    );
  }
  return staffRole;
}
