import { z } from "zod";
import { env } from "../../../config/env.js";
import AppError from "../../../utils/AppError.js";
import { requestDeletion, verifyDeletion, cancelDeletion } from "./account-deletion.service.js";

const verifySchema = z.object({ requestId: z.string().uuid(), otp: z.string().regex(/^\d{6}$/) });
const cancelSchema = z.object({ recoveryToken: z.string().min(1).max(4096) });
function parse(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) throw new AppError("Invalid request body.", 400);
  return result.data;
}
const identity = (req) => ({ userId: req.user.id, sessionId: req.authSession.id });

export async function request(req, res) {
  const data = await requestDeletion(identity(req));
  res.set("Cache-Control", "no-store").json({ success: true, message: "Deletion OTP sent.", data });
}

export async function verify(req, res) {
  const data = await verifyDeletion({ ...identity(req), ...parse(verifySchema, req.body) });
  res.clearCookie(env.refreshCookieName, {
    httpOnly: true, secure: env.nodeEnv === "production", sameSite: "lax", path: "/api/v1/auth",
  });
  res.set("Cache-Control", "no-store").json({ success: true, message: "Account scheduled for deletion. All sessions signed out.", data });
}

export async function cancel(req, res) {
  const { recoveryToken } = parse(cancelSchema, req.body);
  await cancelDeletion(recoveryToken);
  res.set("Cache-Control", "no-store").json({ success: true, message: "Account reactivated. Please sign in again." });
}
