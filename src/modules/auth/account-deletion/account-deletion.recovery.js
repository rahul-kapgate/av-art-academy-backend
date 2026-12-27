import jwt from "jsonwebtoken";
import { env } from "../../../config/env.js";
import AppError from "../../../utils/AppError.js";

const TYPE = "account_deletion_recovery";
const TTL = 600;
const iso = (value) => value ? new Date(value).toISOString() : null;

export function recoveryChallenge(user) {
  if (user.account_status === "active") return null;
  if (user.account_status === "suspended") return { status: 403, code: "ACCOUNT_SUSPENDED", message: "Your account is suspended. Contact the academy." };
  if (user.account_status !== "pending_deletion") return { status: 403, code: "ACCOUNT_UNAVAILABLE", message: "Account unavailable." };
  const deletionScheduledAt = iso(user.deletion_scheduled_at);
  if (!deletionScheduledAt || new Date(deletionScheduledAt).getTime() <= Date.now()) {
    return { status: 403, code: "ACCOUNT_DELETION_EXPIRED",
      message: "Account recovery period has ended." };
  }
  const recoveryToken = jwt.sign({
    type: TYPE, requestedAt: iso(user.deletion_requested_at),
    passwordChangedAt: iso(user.password_changed_at),
  }, env.jwtSecret, { algorithm: "HS256", subject: user.id, expiresIn: TTL });
  return { status: 409, code: "ACCOUNT_PENDING_DELETION",
    message: "Account is scheduled for deletion. Cancel deletion to sign in again.",
    data: { deletionScheduledAt, recoveryToken, recoveryTokenExpiresIn: TTL } };
}

export function readRecoveryToken(token) {
  try {
    const payload = jwt.verify(token, env.jwtSecret, { algorithms: ["HS256"] });
    if (payload.type !== TYPE || !payload.sub || !payload.requestedAt) throw new Error();
    return payload;
  } catch {
    throw new AppError("Invalid or expired recovery token.", 401);
  }
}

export function matchesRecovery(user, payload, now) {
  return user?.role === "user" && user.account_status === "pending_deletion"
    && iso(user.deletion_requested_at) === payload.requestedAt
    && iso(user.password_changed_at) === payload.passwordChangedAt
    && new Date(user.deletion_scheduled_at) > now;
}
