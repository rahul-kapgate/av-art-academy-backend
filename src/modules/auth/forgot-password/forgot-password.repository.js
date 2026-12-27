import { db } from "../../../config/database.js";
import { and, desc, eq, gte, gt, isNull, ne, sql } from "drizzle-orm";
import { otpVerifications as otps, passwordResetSessions as resets, users } from "../../../db/schema.js";
import { fields } from "../../../db/fields.js";

const forgotPassword = (userId) => and(eq(otps.userId, userId), eq(otps.purpose, "forgot_password"));
const activeReset = () => and(isNull(resets.consumedAt), isNull(resets.revokedAt));
const resetLookup = (client, tokenHash) => client.select({
  ...fields(resets, "id", "user_id", "expires_at", "consumed_at", "revoked_at"),
  ...fields(users, "name", "email", "password_hash", "account_status"),
}).from(resets).innerJoin(users, eq(users.id, resets.userId))
  .where(eq(resets.tokenHash, tokenHash)).limit(1);

export const lockEmail = async (client, email) => {
  await client.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${email}))`);
};

export const findUserByEmail = async (email, client = db) => {
  const [user] = await client.select(fields(users, "id", "name", "email", "password_hash",
    "auth_provider", "password_changed_at", "account_status")).from(users)
    .where(sql`LOWER(${users.email}) = LOWER(${email})`).limit(1)
    .for("update");
  return user ?? null;
};

export const findLatestForgotPasswordOtp = async (userId, client = db) => {
  const [otp] = await client.select(fields(otps, "otp_id", "created_at", "expires_at",
    "attempts", "verified_at")).from(otps).where(forgotPassword(userId))
    .orderBy(desc(otps.createdAt)).limit(1);
  return otp ?? null;
};

export const countForgotPasswordOtpsSince = async (userId, since, client = db) => {
  const [result] = await client.select({ count: sql`COUNT(*)::integer` }).from(otps)
    .where(and(forgotPassword(userId), gte(otps.createdAt, since)));
  return result.count;
};

export const expireActiveForgotPasswordOtps = async (userId, client) => {
  await client.update(otps).set({ expiresAt: sql`NOW()` })
    .where(and(forgotPassword(userId), isNull(otps.verifiedAt), gt(otps.expiresAt, sql`NOW()`)));
};

export const createForgotPasswordOtp = async ({ userId, otpHash, expiresAt }, client) => {
  const [otp] = await client.insert(otps).values({
    userId, pendingUserId: null, purpose: "forgot_password", otpHash, expiresAt,
  }).returning(fields(otps, "otp_id", "user_id", "expires_at", "created_at"));
  return otp;
};

export const deleteForgotPasswordOtpById = async (otpId, client = db) => {
  await client.delete(otps).where(and(eq(otps.otpId, otpId),
    eq(otps.purpose, "forgot_password"), isNull(otps.verifiedAt)));
};

export const getForgotPasswordOtpForUpdate = async (userId, client) => {
  const [otp] = await client.select(fields(otps, "otp_id", "user_id", "otp_hash", "expires_at",
    "attempts", "verified_at", "created_at")).from(otps)
    .where(and(forgotPassword(userId), isNull(otps.verifiedAt)))
    .orderBy(desc(otps.createdAt)).limit(1).for("update");
  return otp ?? null;
};

export const incrementOtpAttempts = async (otpId, client) => {
  const [otp] = await client.update(otps).set({ attempts: sql`${otps.attempts} + 1` })
    .where(eq(otps.otpId, otpId)).returning(fields(otps, "attempts"));
  return otp;
};

export const markOtpVerified = async (otpId, client) => {
  await client.update(otps).set({ verifiedAt: sql`NOW()` })
    .where(and(eq(otps.otpId, otpId), isNull(otps.verifiedAt)));
};

export const revokeActiveResetSessions = async (userId, client) => {
  await client.update(resets).set({ revokedAt: sql`NOW()` })
    .where(and(eq(resets.userId, userId), activeReset()));
};

export const createResetSession = async ({ userId, tokenHash, expiresAt }, client) => {
  const [session] = await client.insert(resets).values({ userId, tokenHash, expiresAt })
    .returning(fields(resets, "id", "user_id", "expires_at", "created_at"));
  return session;
};

export const findResetSessionByTokenHash = async (tokenHash, client = db) => {
  const [session] = await resetLookup(client, tokenHash);
  return session ?? null;
};

export const getResetSessionForUpdate = async (tokenHash, client) => {
  // Lock the user first, matching suspension and account deletion lock ordering.
  const [candidate] = await client.select({ userId: resets.userId }).from(resets)
    .where(eq(resets.tokenHash, tokenHash)).limit(1);
  if (!candidate) return null;
  const [owner] = await client.select({ id: users.id }).from(users)
    .where(eq(users.id, candidate.userId)).for("update");
  if (!owner) return null;
  const [session] = await resetLookup(client, tokenHash).for("update", { of: resets });
  return session ?? null;
};

export const updateUserPassword = async ({ userId, passwordHash }, client) => {
  await client.update(users).set({ passwordHash, passwordChangedAt: sql`NOW()`, updatedAt: sql`NOW()` })
    .where(eq(users.id, userId));
};

export const consumeResetSession = async (sessionId, client) => {
  await client.update(resets).set({ consumedAt: sql`NOW()` })
    .where(and(eq(resets.id, sessionId), activeReset()));
};

export const revokeOtherResetSessions = async ({ userId, currentSessionId }, client) => {
  await client.update(resets).set({ revokedAt: sql`NOW()` })
    .where(and(eq(resets.userId, userId), ne(resets.id, currentSessionId), activeReset()));
};
