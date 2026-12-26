import { db } from "../config/database.js";
import { and, eq } from "drizzle-orm";
import { userSessions, users, roles } from "../db/schema.js";
import { fields } from "../db/fields.js";

import AppError from "../utils/AppError.js";

import { verifyAccessToken } from "../utils/accessToken.js";

const invalidSession = () =>
  new AppError("Session is invalid or expired.", 401, {
    code: "INVALID_SESSION",
  });

export const authenticate = async (req, res, next) => {
  const authorization = req.get("authorization");

  if (!authorization || !authorization.startsWith("Bearer ")) {
    throw new AppError("Authentication required.", 401, {
      code: "AUTHENTICATION_REQUIRED",
    });
  }

  const token = authorization.slice(7);

  let payload;

  try {
    payload = verifyAccessToken(token);
  } catch {
    throw invalidSession();
  }

  if (payload.type !== "access" || !payload.sub || !payload.sid) {
    throw invalidSession();
  }

  const [session] = await db.select({
    ...fields(userSessions, "session_id", "user_id", "device_id", "device_name",
      "platform", "expires_at", "revoked_at"),
    ...fields(users, "name", "email", "mobile", "profile_picture", "password_changed_at", "account_status"),
    role_id: roles.id,
    role_name: roles.name,
    role_slug: roles.slug,
  }).from(userSessions).innerJoin(users, eq(users.id, userSessions.userId))
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(userSessions.sessionId, payload.sid), eq(userSessions.userId, payload.sub)))
    .limit(1);

  if (
    !session ||
    session.revoked_at ||
    session.account_status !== "active" ||
    new Date(session.expires_at).getTime() <= Date.now()
  ) {
    throw invalidSession();
  }

  /*
   * JWT generated before password reset.
   */
  if (
    session.password_changed_at &&
    payload.iat * 1000 < new Date(session.password_changed_at).getTime()
  ) {
    throw invalidSession();
  }

  req.user = {
    id: session.user_id,

    name: session.name,

    email: session.email,

    mobile: session.mobile,

    profilePicture: session.profile_picture,

    role: session.role_slug,

    roleId: session.role_id,
  };

  req.authSession = {
    id: session.session_id,

    deviceId: session.device_id,

    deviceName: session.device_name,

    platform: session.platform,
  };

  next();
};
