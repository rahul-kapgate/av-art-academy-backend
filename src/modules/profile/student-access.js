import { and, eq, gt, isNull } from "drizzle-orm";
import { roles, userSessions, users } from "../../db/schema.js";
import AppError from "../../utils/AppError.js";

export const invalidSession = () => new AppError("Session is invalid or expired.", 401);

// Recheck role and account status even if suspension happened after authenticate().
export async function findStudent(client, userId, lock = false) {
  const query = client.select({
    id: users.id, name: users.name, email: users.email,
    passwordHash: users.passwordHash, passwordChangedAt: users.passwordChangedAt,
  }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.id, userId), eq(roles.slug, "user"), eq(users.accountStatus, "active")));
  const [row] = await (lock ? query.for("update", { of: users }) : query);
  if (!row) throw invalidSession();
  return row;
}
export async function requireSession(tx, userId, sessionId, now) {
  const [session] = await tx.select({ id: userSessions.sessionId }).from(userSessions)
    .where(and(eq(userSessions.userId, userId), eq(userSessions.sessionId, sessionId),
      isNull(userSessions.revokedAt), gt(userSessions.expiresAt, now))).for("update");
  if (!session) throw invalidSession();
}
