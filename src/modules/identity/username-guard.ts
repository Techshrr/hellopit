import { eq } from "drizzle-orm";
import type { Database } from "@/shared/db";
import { accounts, usernameAliases } from "./schema";

type DbOrTx = Pick<Database, "select">;

/**
 * 校验用户名是否已被活跃账号、已注销账号或历史别名永久占用。
 */
export async function isUsernameReserved(
  db: DbOrTx,
  usernameLower: string
): Promise<boolean> {
  const [acctRows, aliasRows] = await Promise.all([
    db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.usernameLower, usernameLower))
      .limit(1),
    db
      .select({ id: usernameAliases.id })
      .from(usernameAliases)
      .where(eq(usernameAliases.aliasUsernameLower, usernameLower))
      .limit(1),
  ]);

  return acctRows.length > 0 || aliasRows.length > 0;
}
