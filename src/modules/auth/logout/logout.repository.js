import { db } from "../../../config/database.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { userSessions } from "../../../db/schema.js";

export const revokeCurrentSession = async ({ userId, sessionId }) => {
  await db.update(userSessions).set({
    revokedAt: sql`NOW()`, revokedReason: "logout", updatedAt: sql`NOW()`,
  }).where(and(eq(userSessions.userId, userId), eq(userSessions.sessionId, sessionId),
    isNull(userSessions.revokedAt)));
};

export const revokeAllSessions = async (userId) => {
  await db.update(userSessions).set({
    revokedAt: sql`NOW()`, revokedReason: "logout_all", updatedAt: sql`NOW()`,
  }).where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
};
