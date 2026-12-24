import { db } from "../../../config/database.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { users, userSessions } from "../../../db/schema.js";
import { fields } from "../../../db/fields.js";

export const findUserByEmail = async (email, client = db) => {
  const [user] = await client.select(fields(users,
    "id", "name", "email", "mobile", "profile_picture", "auth_provider",
    "password_hash", "password_changed_at",
  )).from(users).where(sql`LOWER(${users.email}) = LOWER(${email})`).limit(1);
  return user ?? null;
};

export const revokeSameDeviceSession = async ({ userId, deviceId }, client) => {
  await client.update(userSessions).set({
    revokedAt: sql`NOW()`, revokedReason: "same_device_login", updatedAt: sql`NOW()`,
  }).where(and(eq(userSessions.userId, userId), eq(userSessions.deviceId, deviceId),
    isNull(userSessions.revokedAt)));
};

export const createSession = async ({
  userId, refreshTokenHash, expiresAt, deviceId, deviceName, platform, ipAddress, userAgent,
}, client) => {
  const [session] = await client.insert(userSessions).values({
    userId, refreshTokenHash, expiresAt, deviceId, deviceName: deviceName ?? null,
    platform, lastUsedAt: sql`NOW()`, ipAddress: ipAddress ?? null, userAgent: userAgent ?? null,
  }).returning(fields(userSessions, "session_id", "user_id", "device_id", "device_name",
    "platform", "expires_at", "created_at"));
  return session;
};
