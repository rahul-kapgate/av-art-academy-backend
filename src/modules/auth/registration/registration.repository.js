import { db } from "../../../config/database.js";
import { and, desc, eq, gt, gte, isNull, sql } from "drizzle-orm";
import { otpVerifications as otps, pendingUsers, roles, users } from "../../../db/schema.js";
import { fields } from "../../../db/fields.js";

const pendingFields = fields(pendingUsers, "id", "name", "email", "mobile", "password_hash",
  "expires_at", "created_at");
const pendingReturn = fields(pendingUsers, "id", "name", "email", "mobile", "expires_at");
const activeRegistration = (pendingUserId) => and(eq(otps.pendingUserId, pendingUserId),
  eq(otps.purpose, "registration"), isNull(otps.verifiedAt));

export const lockEmail = async (client, email) => {
  await client.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${email}))`);
};

export const findUserByEmail = async (email, client = db) => {
  const [user] = await client.select(fields(users, "id", "email")).from(users)
    .where(sql`LOWER(${users.email}) = LOWER(${email})`).limit(1);
  return user ?? null;
};

export const findUserByMobile = async (mobile, client = db) => {
  if (!mobile) return null;
  const [user] = await client.select(fields(users, "id", "mobile")).from(users)
    .where(eq(users.mobile, mobile)).limit(1);
  return user ?? null;
};

export const findPendingUserByEmailForUpdate = async (email, client) => {
  const [user] = await client.select(pendingFields).from(pendingUsers)
    .where(sql`LOWER(${pendingUsers.email}) = LOWER(${email})`).limit(1).for("update");
  return user ?? null;
};

export const findPendingUserByIdForUpdate = async (pendingUserId, client) => {
  const [user] = await client.select(pendingFields).from(pendingUsers)
    .where(eq(pendingUsers.id, pendingUserId)).for("update");
  return user ?? null;
};

export const createPendingUser = async ({ name, email, mobile, passwordHash, expiresAt }, client) => {
  const [user] = await client.insert(pendingUsers).values({
    name, email, mobile: mobile ?? null, passwordHash, expiresAt,
  }).returning(pendingReturn);
  return user;
};

export const updatePendingUser = async (pendingUserId, { name, email, mobile, passwordHash, expiresAt }, client) => {
  const [user] = await client.update(pendingUsers).set({
    name, email, mobile: mobile ?? null, passwordHash, expiresAt,
  }).where(eq(pendingUsers.id, pendingUserId)).returning(pendingReturn);
  return user;
};

export const findLatestRegistrationOtp = async (pendingUserId, client) => {
  const [otp] = await client.select(fields(otps, "otp_id", "created_at", "expires_at", "attempts"))
    .from(otps).where(activeRegistration(pendingUserId)).orderBy(desc(otps.createdAt)).limit(1);
  return otp ?? null;
};

// Newest first. Rows are kept after they expire so the hourly limit can count them.
export const recentRegistrationOtps = async (pendingUserId, since, limit, client) =>
  client.select(fields(otps, "created_at")).from(otps)
    .where(and(activeRegistration(pendingUserId), gte(otps.createdAt, since)))
    .orderBy(desc(otps.createdAt)).limit(limit);

export const expirePendingRegistrationOtps = async (pendingUserId, client) => {
  await client.update(otps).set({ expiresAt: sql`NOW()` })
    .where(and(activeRegistration(pendingUserId), gt(otps.expiresAt, sql`NOW()`)));
};

export const createRegistrationOtp = async ({ pendingUserId, otpHash, expiresAt }, client) => {
  const [otp] = await client.insert(otps).values({
    pendingUserId, purpose: "registration", otpHash, expiresAt,
  }).returning(fields(otps, "otp_id", "pending_user_id", "expires_at", "created_at"));
  return otp;
};

export const deleteOtpById = async (otpId, client = db) => {
  await client.delete(otps).where(and(eq(otps.otpId, otpId), isNull(otps.verifiedAt)));
};

export const getRegistrationVerificationForUpdate = async (verificationId, client) => {
  const [verification] = await client.select({
    ...fields(otps, "otp_id", "pending_user_id", "otp_hash", "attempts", "verified_at"),
    otp_expires_at: otps.expiresAt,
    ...fields(pendingUsers, "name", "email", "mobile", "password_hash"),
    pending_expires_at: pendingUsers.expiresAt,
  }).from(otps).innerJoin(pendingUsers, eq(pendingUsers.id, otps.pendingUserId))
    .where(and(eq(otps.otpId, verificationId), eq(otps.purpose, "registration")))
    .limit(1).for("update", { of: [otps, pendingUsers] });
  return verification ?? null;
};

export const incrementOtpAttempts = async (otpId, client) => {
  const [otp] = await client.update(otps).set({ attempts: sql`${otps.attempts} + 1` })
    .where(eq(otps.otpId, otpId)).returning(fields(otps, "attempts"));
  return otp;
};

export const createUser = async ({ name, email, mobile, passwordHash }, client) => {
  const [user] = await client.insert(users).values({
    name, email, mobile: mobile ?? null, passwordHash, authProvider: "email",
    roleId: sql`(${client.select({ id: roles.id }).from(roles).where(eq(roles.slug, "user"))})`,
  }).returning(fields(users, "id", "name", "email", "mobile", "profile_picture",
    "auth_provider", "role_id", "created_at"));
  return user;
};

export const transferOtpToUser = async ({ otpId, userId }, client) => {
  await client.update(otps).set({ pendingUserId: null, userId, verifiedAt: sql`NOW()` })
    .where(eq(otps.otpId, otpId));
};

export const deletePendingUser = async (pendingUserId, client) => {
  await client.delete(pendingUsers).where(eq(pendingUsers.id, pendingUserId));
};
