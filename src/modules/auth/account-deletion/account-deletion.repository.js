import { and, eq, desc, gte, gt, isNull, lte, sql } from "drizzle-orm";
import { db } from "../../../config/database.js";
import { users, roles, otpVerifications as otps, userSessions, passwordResetSessions, courses } from "../../../db/schema.js";
import { fields } from "../../../db/fields.js";
import { queueCleanup } from "../../resources/resource.repository.js";
import { avatarLocation } from "../../profile/profile-picture.location.js";

export const PURPOSE = "account_deletion";
export const ownOtp = (userId) => and(eq(otps.userId, userId), eq(otps.purpose, PURPOSE));

export async function lockUser(tx, userId) {
  const [user] = await tx.select({
    ...fields(users, "id", "name", "email", "password_changed_at", "account_status",
      "deletion_requested_at", "deletion_scheduled_at"),
    role: roles.slug,
  }).from(users).innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId)).for("update", { of: users });
  return user;
}

export async function hasActiveSession(tx, userId, sessionId, now) {
  const [session] = await tx.select({ id: userSessions.sessionId }).from(userSessions)
    .where(and(eq(userSessions.userId, userId), eq(userSessions.sessionId, sessionId),
      isNull(userSessions.revokedAt), gt(userSessions.expiresAt, now)))
    .for("update");
  return Boolean(session);
}

export async function recentOtps(tx, userId, since) {
  return tx.select({ createdAt: otps.createdAt }).from(otps)
    .where(and(ownOtp(userId), gte(otps.createdAt, since)))
    .orderBy(desc(otps.createdAt)).limit(5);
}

export async function expireOtps(tx, userId, now, all = false) {
  await tx.update(otps).set({ expiresAt: now }).where(and(
    all ? eq(otps.userId, userId) : ownOtp(userId), isNull(otps.verifiedAt), gt(otps.expiresAt, now)));
}

export async function createOtp(tx, userId, otpHash, expiresAt, now) {
  const [row] = await tx.insert(otps).values({
    userId, purpose: PURPOSE, otpHash, expiresAt, createdAt: now,
  }).returning({ requestId: otps.otpId, expiresAt: otps.expiresAt });
  return row;
}

export async function expireOtp(requestId) {
  await db.update(otps).set({ expiresAt: new Date() })
    .where(and(eq(otps.otpId, requestId), eq(otps.purpose, PURPOSE), isNull(otps.verifiedAt)));
}

export async function lockOtp(tx, userId, requestId) {
  const [row] = await tx.select().from(otps)
    .where(and(ownOtp(userId), eq(otps.otpId, requestId))).for("update");
  return row;
}

export async function recordFailedOtp(tx, otp, now, maxAttempts) {
  const attempts = otp.attempts + 1;
  await tx.update(otps).set({
    attempts, ...(attempts >= maxAttempts ? { expiresAt: now } : {}),
  }).where(eq(otps.otpId, otp.otpId));
}

export async function ownsCourses(tx, userId) {
  const [course] = await tx.select({ id: courses.id }).from(courses)
    .where(eq(courses.createdBy, userId)).limit(1);
  return Boolean(course);
}

export async function scheduleDeletion(tx, userId, otpId, now, scheduledAt) {
  await tx.update(otps).set({ verifiedAt: now }).where(eq(otps.otpId, otpId));
  await tx.update(users).set({
    accountStatus: "pending_deletion", deletionRequestedAt: now,
    deletionScheduledAt: scheduledAt, updatedAt: now,
  }).where(eq(users.id, userId));
  await tx.update(userSessions).set({
    revokedAt: now, revokedReason: "account_deletion", updatedAt: now,
  }).where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
  await tx.update(passwordResetSessions).set({ revokedAt: now })
    .where(and(eq(passwordResetSessions.userId, userId),
      isNull(passwordResetSessions.revokedAt), isNull(passwordResetSessions.consumedAt)));
  await expireOtps(tx, userId, now, true);
}

export async function reactivateUser(tx, userId, now) {
  await tx.update(users).set({
    accountStatus: "active", deletionRequestedAt: null,
    deletionScheduledAt: null, updatedAt: now,
  }).where(eq(users.id, userId));
}

export async function dueUsers(now, limit) {
  return db.select({ id: users.id }).from(users).innerJoin(roles, eq(users.roleId, roles.id))
    .where(and(eq(roles.slug, "user"), eq(users.accountStatus, "pending_deletion"),
      lte(users.deletionScheduledAt, now),
      sql`NOT EXISTS (SELECT 1 FROM ${courses} WHERE ${courses.createdBy} = ${users.id})`))
    .orderBy(users.deletionScheduledAt).limit(limit);
}

export async function deleteUser(tx, userId) {
  // The storage cleanup job removes the uploaded profile picture after deletion.
  const [avatar] = await tx.select({
    storageProvider: users.avatarStorageProvider, storageBucket: users.avatarStorageBucket, objectKey: users.avatarObjectKey,
  }).from(users).where(eq(users.id, userId));
  if (avatar) await queueCleanup(tx, avatarLocation(avatar));
  await tx.delete(users).where(eq(users.id, userId));
}
