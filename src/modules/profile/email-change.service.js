import { and, desc, eq, gt, gte, isNull, sql } from "drizzle-orm";
import { env } from "../../config/env.js";
import logger from "../../config/logger.js";
import { otpVerifications as otps, passwordResetSessions, roles, userSessions, users } from "../../db/schema.js";
import { sendEmailChangeOtpEmail, sendEmailChangedNotice } from "../../services/email/resend.service.js";
import AppError from "../../utils/AppError.js";
import { generateOtp, hashOtp, verifyOtp } from "../../utils/otp.js";
import { verifyPassword } from "../../utils/password.js";

const PURPOSE = "email_change";
const MAX_PER_HOUR = 5;
const ownOtp = userId => and(eq(otps.userId, userId), eq(otps.purpose, PURPOSE));
// Bind the code to the new address as well as to the student.
const otpPurpose = email => `${PURPOSE}:${email}`;
const invalidSession = () => new AppError("Session is invalid or expired.", 401);
const invalidCode = () => new AppError("Invalid or expired verification code.", 400, { code: "INVALID_OR_EXPIRED_OTP" });
const emailTaken = () => new AppError("An account already exists with this email.", 409, { code: "EMAIL_ALREADY_REGISTERED" });

// Same advisory locks as registration/password reset and Google sign-in.
// Always taken before the user row, matching the lock order in those flows.
async function lockEmail(tx, email) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${email}))`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`email:${email}`}))`);
}
async function findStudent(client, userId, lock = false) {
  const query = client.select({
    id: users.id, email: users.email, passwordHash: users.passwordHash, passwordChangedAt: users.passwordChangedAt,
  }).from(users).innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.id, userId), eq(roles.slug, "user"), eq(users.accountStatus, "active")));
  const [row] = await (lock ? query.for("update", { of: users }) : query);
  if (!row) throw invalidSession();
  return row;
}
async function requireSession(tx, userId, sessionId, now) {
  const [session] = await tx.select({ id: userSessions.sessionId }).from(userSessions)
    .where(and(eq(userSessions.userId, userId), eq(userSessions.sessionId, sessionId),
      isNull(userSessions.revokedAt), gt(userSessions.expiresAt, now))).for("update");
  if (!session) throw invalidSession();
}
async function requireAvailable(tx, email) {
  const [row] = await tx.select({ id: users.id }).from(users)
    .where(sql`LOWER(${users.email}) = ${email}`).limit(1);
  if (row) throw emailTaken();
}

export function createEmailChangeService(database, {
  sendOtp = sendEmailChangeOtpEmail, sendNotice = sendEmailChangedNotice, clock = () => new Date(),
} = {}) {
  return {
    async request({ userId, sessionId, newEmail, password }) {
      const student = await findStudent(database, userId);
      if (!student.passwordHash) {
        throw new AppError("This account signs in with Google, so its email cannot be changed here.", 409,
          { code: "EMAIL_MANAGED_BY_GOOGLE" });
      }
      // Argon2 is deliberately slow; do not hold a transaction open for it.
      if (!await verifyPassword(student.passwordHash, password)) {
        // 400, not 401: the session is still valid.
        throw new AppError("Current password is incorrect.", 400, { code: "INVALID_PASSWORD" });
      }
      const otp = generateOtp();
      const request = await database.transaction(async tx => {
        await lockEmail(tx, newEmail);
        const now = clock();
        const current = await findStudent(tx, userId, true);
        await requireSession(tx, userId, sessionId, now);
        if (current.passwordHash !== student.passwordHash) throw invalidSession();
        if (current.email.toLowerCase() === newEmail) throw new AppError("This is already your email address.", 400);
        const recent = await tx.select({ createdAt: otps.createdAt }).from(otps)
          .where(and(ownOtp(userId), gte(otps.createdAt, new Date(now.getTime() - 3600000))))
          .orderBy(desc(otps.createdAt)).limit(MAX_PER_HOUR);
        if (recent.length >= MAX_PER_HOUR) throw new AppError("Too many email change requests. Try again later.", 429);
        const wait = recent[0] ? env.otpResendCooldownSeconds - Math.floor((now - recent[0].createdAt) / 1000) : 0;
        if (wait > 0) throw new AppError(`Please wait ${wait} seconds before requesting another code.`, 429);
        await requireAvailable(tx, newEmail);
        // Only the newest code can be used.
        await tx.update(otps).set({ expiresAt: now })
          .where(and(ownOtp(userId), isNull(otps.verifiedAt), gt(otps.expiresAt, now)));
        const [row] = await tx.insert(otps).values({
          userId, purpose: PURPOSE, targetEmail: newEmail, createdAt: now,
          otpHash: hashOtp({ otp, ownerId: userId, purpose: otpPurpose(newEmail) }),
          expiresAt: new Date(now.getTime() + env.otpExpiryMinutes * 60000),
        }).returning({ requestId: otps.otpId, expiresAt: otps.expiresAt });
        return row;
      });
      try {
        await sendOtp({ email: newEmail, otp, requestId: request.requestId });
      } catch {
        // The student never received this code, so it must not count as a request.
        await database.delete(otps).where(and(eq(otps.otpId, request.requestId), isNull(otps.verifiedAt)));
        throw new AppError("Unable to send the verification code. Please try again later.", 503);
      }
      return { ...request, newEmail, resendAfter: env.otpResendCooldownSeconds };
    },

    async verify({ userId, sessionId, requestId, otp }) {
      const [target] = await database.select({ email: otps.targetEmail }).from(otps)
        .where(and(ownOtp(userId), eq(otps.otpId, requestId)));
      if (!target) throw invalidCode();
      let result;
      try {
        result = await database.transaction(async tx => {
          await lockEmail(tx, target.email);
          const now = clock();
          const student = await findStudent(tx, userId, true);
          await requireSession(tx, userId, sessionId, now);
          const [row] = await tx.select().from(otps)
            .where(and(ownOtp(userId), eq(otps.otpId, requestId))).for("update");
          if (!row || row.verifiedAt || row.expiresAt <= now || row.attempts >= env.otpMaxAttempts ||
              // A password change cancels every email change started before it.
              (student.passwordChangedAt && student.passwordChangedAt >= row.createdAt)) throw invalidCode();
          if (!verifyOtp({ otp, ownerId: userId, purpose: otpPurpose(row.targetEmail), expectedHash: row.otpHash })) {
            const attempts = row.attempts + 1;
            await tx.update(otps).set({ attempts, ...(attempts >= env.otpMaxAttempts ? { expiresAt: now } : {}) })
              .where(eq(otps.otpId, requestId));
            // Return, rather than throw, so the failed attempt is committed.
            return { invalid: true };
          }
          await requireAvailable(tx, row.targetEmail);
          await tx.update(otps).set({ verifiedAt: now }).where(eq(otps.otpId, requestId));
          await tx.update(users).set({ email: row.targetEmail, updatedAt: now }).where(eq(users.id, userId));
          // Sign out everywhere, and cancel reset links/codes sent to the old address.
          await tx.update(userSessions).set({ revokedAt: now, revokedReason: "email_changed", updatedAt: now })
            .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
          await tx.update(passwordResetSessions).set({ revokedAt: now })
            .where(and(eq(passwordResetSessions.userId, userId),
              isNull(passwordResetSessions.revokedAt), isNull(passwordResetSessions.consumedAt)));
          await tx.update(otps).set({ expiresAt: now })
            .where(and(eq(otps.userId, userId), isNull(otps.verifiedAt), gt(otps.expiresAt, now)));
          return { oldEmail: student.email, newEmail: row.targetEmail };
        });
      } catch (error) {
        const cause = error.cause ?? error;
        if (cause.code === "23505" && cause.constraint === "users_email_unique") throw emailTaken();
        throw error;
      }
      if (result.invalid) throw invalidCode();
      try {
        await sendNotice({ email: result.oldEmail, newEmail: result.newEmail, requestId });
      } catch {
        logger.warn("Email changed; notice to the previous address could not be sent");
      }
      return { email: result.newEmail };
    },
  };
}
