import type { Prisma, RefreshFamily } from "@prisma/client";
import { env } from "../../config/env.js";

export async function lockRefreshFamily(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<RefreshFamily | undefined> {
  const mysql = env.DB_PROVIDER === "mysql";
  const rows = await tx.$queryRawUnsafe<RefreshFamily[]>(
    mysql
      ? "SELECT * FROM `RefreshFamily` WHERE id = ? FOR UPDATE"
      : 'SELECT * FROM "RefreshFamily" WHERE id = $1 FOR UPDATE',
    id,
  );
  return rows[0];
}

/** Access changed: every refresh session must re-authenticate under the new rules. */
export async function revokeUserSessions(
  client: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const now = new Date();
  await client.refreshFamily.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  });
  await client.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  });
}
