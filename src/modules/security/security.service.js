import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { env } from "../../config/env.js";
import logger from "../../config/logger.js";
import { otpVerifications as otps, passwordResetSessions, users, userSessions } from "../../db/schema.js";
import { sendPasswordChangedEmail } from "../../services/email/resend.service.js";
import AppError from "../../utils/AppError.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import { findStudent, invalidSession, requireSession } from "../profile/student-access.js";
import { deviceLabel } from "./device-label.js";

const activeSessions = userId => and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt));

export function createSecurityService(database, { sendNotice = sendPasswordChangedEmail } = {}) {
  // Lock the student first, matching login, suspension and account deletion.
  const withStudent = ({ userId, sessionId }, work) => database.transaction(async tx => {
    const now = new Date();
    const student = await findStudent(tx, userId, true);
    await requireSession(tx, userId, sessionId, now);
    return work(tx, student, now);
  });
  const revoke = async (tx, where, reason, now) => (await tx.update(userSessions)
    .set({ revokedAt: now, revokedReason: reason, updatedAt: now }).where(where)
    .returning({ id: userSessions.sessionId })).length;

  return {
    async overview({ userId, sessionId }) {
      const student = await findStudent(database, userId);
      const rows = await database.select({
        id: userSessions.sessionId, deviceName: userSessions.deviceName, platform: userSessions.platform,
        userAgent: userSessions.userAgent, createdAt: userSessions.createdAt, lastUsedAt: userSessions.lastUsedAt,
      }).from(userSessions).where(and(activeSessions(userId), gt(userSessions.expiresAt, new Date()),
        // A password reset invalidates older sessions without marking them revoked.
        student.passwordChangedAt ? gt(userSessions.createdAt, student.passwordChangedAt) : undefined))
        .orderBy(desc(sql`${userSessions.sessionId} = ${sessionId}`),
          desc(sql`coalesce(${userSessions.lastUsedAt}, ${userSessions.createdAt})`)).limit(50);
      return {
        canChangePassword: Boolean(student.passwordHash),
        passwordChangedAt: student.passwordChangedAt,
        deletionRecoveryDays: env.accountDeletionRecoveryDays,
        // Tokens, device IDs, IP addresses and raw user agents are not returned.
        sessions: rows.map(row => ({
          id: row.id, label: deviceLabel(row), platform: row.platform,
          signedInAt: row.createdAt, lastActiveAt: row.lastUsedAt ?? row.createdAt, isCurrent: row.id === sessionId,
        })),
      };
    },
    async changePassword({ currentPassword, newPassword, ...identity }) {
      const before = await findStudent(database, identity.userId);
      if (!before.passwordHash) {
        throw new AppError("This account signs in with Google and has no password.", 409, { code: "NO_PASSWORD" });
      }
      // Argon2 is deliberately slow; do not hold a transaction open for it.
      if (!await verifyPassword(before.passwordHash, currentPassword)) {
        // 400, not 401: the session is still valid.
        throw new AppError("Current password is incorrect.", 400, { code: "INVALID_PASSWORD" });
      }
      if (currentPassword === newPassword) {
        throw new AppError("Choose a password different from your current password.", 400, { code: "PASSWORD_REUSE" });
      }
      const passwordHash = await hashPassword(newPassword);
      await withStudent(identity, async (tx, student, now) => {
        // The password changed while hashing, e.g. through Forgot password.
        if (student.passwordHash !== before.passwordHash) throw invalidSession();
        // JWT iat has whole-second precision. Truncate so an immediate new login is
        // accepted; every earlier session is explicitly revoked below.
        const changedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
        await tx.update(users).set({ passwordHash, passwordChangedAt: changedAt, updatedAt: now })
          .where(eq(users.id, student.id));
        await revoke(tx, activeSessions(student.id), "password_changed", now);
        await tx.update(passwordResetSessions).set({ revokedAt: now })
          .where(and(eq(passwordResetSessions.userId, student.id),
            isNull(passwordResetSessions.revokedAt), isNull(passwordResetSessions.consumedAt)));
        await tx.update(otps).set({ expiresAt: now })
          .where(and(eq(otps.userId, student.id), isNull(otps.verifiedAt), gt(otps.expiresAt, now)));
      });
      try {
        await sendNotice({ email: before.email, name: before.name, resetSessionId: randomUUID() });
      } catch {
        logger.warn("Password changed; confirmation email could not be sent");
      }
    },
    revokeSession({ targetId, ...identity }) {
      if (targetId === identity.sessionId) throw new AppError("Use Logout to sign out of this device.", 409);
      return withStudent(identity, async (tx, student, now) => {
        const count = await revoke(tx, and(activeSessions(student.id), eq(userSessions.sessionId, targetId)), "device_logout", now);
        if (!count) throw new AppError("This device is already signed out.", 404);
      });
    },
    revokeOthers(identity) {
      return withStudent(identity, (tx, student, now) =>
        revoke(tx, and(activeSessions(student.id), ne(userSessions.sessionId, identity.sessionId)), "logout_others", now));
    },
  };
}
