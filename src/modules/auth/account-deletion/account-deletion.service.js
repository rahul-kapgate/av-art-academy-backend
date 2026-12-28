import { db } from "../../../config/database.js";
import { env } from "../../../config/env.js";
import logger from "../../../config/logger.js";
import AppError from "../../../utils/AppError.js";
import { generateOtp, hashOtp, verifyOtp } from "../../../utils/otp.js";
import {
  sendAccountDeletionCancelledEmail, sendAccountDeletionNotice, sendAccountDeletionOtpEmail,
} from "../../../services/email/resend.service.js";
import { runInBackground } from "../../../services/email/email.client.js";
import * as repo from "./account-deletion.repository.js";
import { readRecoveryToken, matchesRecovery } from "./account-deletion.recovery.js";

async function requireActiveUser(tx, userId, sessionId, now) {
  const user = await repo.lockUser(tx, userId);
  if (!user || user.account_status !== "active" ||
      !await repo.hasActiveSession(tx, userId, sessionId, now)) {
    throw new AppError("Session is invalid or expired.", 401);
  }
  if (user.role !== "user") throw new AppError("Only student accounts can be deleted using this API.", 403);
  if (await repo.ownsCourses(tx, userId)) throw new AppError("Transfer owned courses before deleting this account.", 409);
  return user;
}

export async function requestDeletion({ userId, sessionId }) {
  const otp = generateOtp();
  const { email, name, ...request } = await db.transaction(async (tx) => {
    const now = new Date();
    const user = await requireActiveUser(tx, userId, sessionId, now);
    const recent = await repo.recentOtps(tx, userId, new Date(now.getTime() - 3600000));
    if (recent.length >= 5) throw new AppError("Too many deletion requests. Try again later.", 429);
    if (recent[0] && now - recent[0].createdAt < env.otpResendCooldownSeconds * 1000) {
      throw new AppError("Please wait before requesting another OTP.", 429);
    }
    await repo.expireOtps(tx, userId, now);
    const row = await repo.createOtp(tx, userId,
      hashOtp({ otp, ownerId: userId, purpose: repo.PURPOSE }),
      new Date(now.getTime() + env.otpExpiryMinutes * 60000), now);
    return { ...row, email: user.email, name: user.name };
  });
  try {
    await sendAccountDeletionOtpEmail({ email, name, otp, requestId: request.requestId });
  } catch {
    await repo.expireOtp(request.requestId);
    throw new AppError("Unable to send deletion OTP. Please try again later.", 503);
  }
  return request;
}

export async function verifyDeletion({ userId, sessionId, requestId, otp }) {
  const result = await db.transaction(async (tx) => {
    const now = new Date();
    const user = await requireActiveUser(tx, userId, sessionId, now);
    const row = await repo.lockOtp(tx, userId, requestId);
    if (!row || row.verifiedAt || row.expiresAt <= now || row.attempts >= env.otpMaxAttempts) {
      throw new AppError("Invalid or expired deletion OTP.", 400);
    }
    if (!verifyOtp({ otp, ownerId: userId, purpose: repo.PURPOSE, expectedHash: row.otpHash })) {
      await repo.recordFailedOtp(tx, row, now, env.otpMaxAttempts);
      // Return, rather than throw, so the failed attempt is committed.
      return { invalid: true };
    }
    const deletionScheduledAt = new Date(now.getTime() + env.accountDeletionRecoveryDays * 86400000);
    await repo.scheduleDeletion(tx, userId, requestId, now, deletionScheduledAt);
    return { email: user.email, name: user.name, deletionRequestedAt: now, deletionScheduledAt };
  });
  if (result.invalid) throw new AppError("Invalid deletion OTP.", 400);
  const { email, name, ...schedule } = result;
  try {
    await sendAccountDeletionNotice({ email, name, requestId, ...schedule });
  } catch {
    logger.warn("Account deletion scheduled; confirmation email could not be sent");
  }
  return { ...schedule, recoveryDays: env.accountDeletionRecoveryDays };
}

export async function cancelDeletion(recoveryToken) {
  const payload = readRecoveryToken(recoveryToken);
  const { email, name } = await db.transaction(async (tx) => {
    const user = await repo.lockUser(tx, payload.sub);
    const now = new Date();
    if (!matchesRecovery(user, payload, now)) {
      throw new AppError("Recovery is no longer available. Sign in again to request a new token.", 409);
    }
    await repo.reactivateUser(tx, user.id, now);
    return user;
  });
  // The request time makes the id unique, so a later cancellation is emailed too.
  runInBackground(() => sendAccountDeletionCancelledEmail({
    email, name, id: `${payload.sub}/${payload.requestedAt}`,
  }));
}

export async function processDueAccountDeletions(limit = 100) {
  const candidates = await repo.dueUsers(new Date(), limit);
  const result = { scanned: candidates.length, deleted: 0, skipped: 0, failed: 0 };
  for (const { id } of candidates) {
    try {
      const deleted = await db.transaction(async (tx) => {
        const user = await repo.lockUser(tx, id);
        if (!user || user.role !== "user" || user.account_status !== "pending_deletion"
            || user.deletion_scheduled_at > new Date() || await repo.ownsCourses(tx, id)) return false;
        await repo.deleteUser(tx, id);
        return true;
      });
      result[deleted ? "deleted" : "skipped"]++;
    } catch (error) {
      result.failed++;
      logger.error({ userId: id, code: error.cause?.code ?? error.code }, "Account deletion failed; retry on next run");
    }
  }
  return result;
}
