import { and, eq, isNull, sql } from "drizzle-orm";
import { userSessions, users, roles } from "../../../db/schema.js";
import { fields } from "../../../db/fields.js";

export const getSessionForRefresh = async (refreshTokenHash, client) => {
  const [session] = await client.select({
    ...fields(userSessions, "session_id", "user_id", "platform", "expires_at", "revoked_at", "created_at"),
    password_changed_at: users.passwordChangedAt,
    account_status: users.accountStatus,
    ...fields(users, "name", "email", "mobile", "profile_picture", "auth_provider"),
    role: roles.slug,
  }).from(userSessions).innerJoin(users, eq(users.id, userSessions.userId))
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(userSessions.refreshTokenHash, refreshTokenHash)).limit(1)
    .for("update", { of: userSessions });
  return session ?? null;
};

export const rotateRefreshToken = async ({ sessionId, refreshTokenHash, ipAddress, userAgent }, client) => {
  await client.update(userSessions).set({
    refreshTokenHash, lastUsedAt: sql`NOW()`, ipAddress: ipAddress ?? null,
    userAgent: userAgent ?? null, updatedAt: sql`NOW()`,
  }).where(and(eq(userSessions.sessionId, sessionId), isNull(userSessions.revokedAt)));
};

export const revokeRefreshSession = async ({ sessionId, reason }, client) => {
  await client.update(userSessions).set({
    revokedAt: sql`NOW()`, revokedReason: reason, updatedAt: sql`NOW()`,
  }).where(and(eq(userSessions.sessionId, sessionId), isNull(userSessions.revokedAt)));
};
