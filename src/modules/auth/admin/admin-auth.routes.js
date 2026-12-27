import { Router } from "express";
import { env } from "../../../config/env.js";
import AppError from "../../../utils/AppError.js";
import { loginRateLimit, refreshRateLimit } from "../../../middlewares/authRateLimit.js";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requireRole } from "../../../middlewares/requireRole.js";
import { parseLoginInput } from "../login/login.validation.js";
import { loginUser } from "../login/login.service.js";
import { refreshSession } from "../refresh-token/refresh-token.service.js";
import { logoutCurrentDevice } from "../logout/logout.service.js";

export const adminAuthRoutes = Router();
// Isolate admin and student cookies, even when both apps use localhost.
const cookieName = `${env.refreshCookieName}_admin`;
const cookieOptions = {
  httpOnly: true,
  secure: env.nodeEnv === "production",
  sameSite: "lax",
  path: "/api/v1/admin/auth",
};
const allowedOrigins = new Set((process.env.FRONTEND_URLS || "")
  .split(",").map(origin => origin.trim()).filter(Boolean));

adminAuthRoutes.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  const origin = req.get("Origin");
  // Browser cookie-authenticated mutations must come from an approved origin.
  const ownDevOrigin = env.nodeEnv !== "production" && origin === `${req.protocol}://${req.get("host")}`;
  if (origin && !allowedOrigins.has(origin) && !ownDevOrigin) {
    return next(new AppError("Origin not allowed.", 403));
  }
  next();
});

const requestInfo = req => ({
  ipAddress: req.ip,
  userAgent: req.get("user-agent") ?? null,
  requiredRole: "admin",
});

function respond(res, result) {
  res.cookie(cookieName, result.refreshToken, {
    ...cookieOptions, expires: new Date(result.sessionExpiresAt),
  });
  return res.json({ success: true, data: {
    user: result.user,
    accessToken: result.accessToken,
    accessTokenExpiresIn: result.accessTokenExpiresIn,
    sessionExpiresAt: result.sessionExpiresAt,
  } });
}

adminAuthRoutes.post("/login", loginRateLimit, async (req, res) => {
  if (req.body?.platform !== "web") throw new AppError("Admin login requires a web client.", 400);
  const input = parseLoginInput(req.body);
  const result = await loginUser({ ...input, ...requestInfo(req) });
  if (result.recovery) {
    const { status, ...body } = result.recovery;
    return res.status(status).json({ success: false, ...body });
  }
  return respond(res, result);
});

adminAuthRoutes.post("/refresh", refreshRateLimit, async (req, res) => {
  // Cookie only: never accept a student cookie or a refresh token in JSON.
  const result = await refreshSession({
    refreshToken: req.cookies?.[cookieName], ...requestInfo(req),
  });
  return respond(res, result);
});

adminAuthRoutes.post("/logout", authenticate, requireRole("admin"), async (req, res) => {
  await logoutCurrentDevice({ userId: req.user.id, sessionId: req.authSession.id });
  res.clearCookie(cookieName, cookieOptions);
  res.json({ success: true, message: "Logged out successfully." });
});
