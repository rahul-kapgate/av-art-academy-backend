import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { eq } from "drizzle-orm";

let engine, server, db, pool, acquire, schema, registration, login, google, refresh,
  logout, forgot, admin, publicCourses, adminService, refreshService, registrationService,
  hashOtp, tokenHash, hashPassword, authenticate, generateAccessToken;
let user, session, course;

before(async () => {
  engine = await PGlite.create();
  await engine.exec(await readFile(new URL("../fixtures/orm-schema.sql", import.meta.url), "utf8"));
  server = new PGLiteSocketServer({ db: engine, host: "127.0.0.1", port: 0 });
  await server.start();
  // Always overwrite DATABASE_URL before importing the app; tests never use Supabase.
  process.env.DATABASE_URL = `postgresql://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`;
  for (const key of ["JWT_SECRET", "RESEND_API_KEY", "RESEND_FROM_EMAIL", "OTP_HMAC_SECRET",
    "GOOGLE_WEB_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "IMAGEKIT_PRIVATE_KEY",
    "IMAGEKIT_PUBLIC_KEY", "IMAGEKIT_URL_ENDPOINT"]) process.env[key] = "orm-test-placeholder";

  ({ db, pool, acquireTransactionClient: acquire } = await import("../../src/config/database.js"));
  schema = await import("../../src/db/schema.js");
  registration = await import("../../src/modules/auth/registration/registration.repository.js");
  login = await import("../../src/modules/auth/login/login.repository.js");
  google = await import("../../src/modules/auth/google/google.repository.js");
  refresh = await import("../../src/modules/auth/refresh-token/refresh-token.repository.js");
  logout = await import("../../src/modules/auth/logout/logout.repository.js");
  forgot = await import("../../src/modules/auth/forgot-password/forgot-password.repository.js");
  admin = await import("../../src/modules/course/admin/course-admin.repository.js");
  publicCourses = await import("../../src/modules/course/public/course.repository.js");
  adminService = await import("../../src/modules/course/admin/course-admin.service.js");
  refreshService = await import("../../src/modules/auth/refresh-token/refresh-token.service.js");
  registrationService = await import("../../src/modules/auth/registration/registration.service.js");
  ({ hashOtp } = await import("../../src/utils/otp.js"));
  ({ hashRefreshToken: tokenHash } = await import("../../src/utils/refreshToken.js"));
  ({ hashPassword } = await import("../../src/utils/password.js"));
  ({ authenticate } = await import("../../src/middlewares/authenticate.js"));
  ({ generateAccessToken } = await import("../../src/utils/accessToken.js"));
  await db.insert(schema.roles).values({ name: "User", slug: "user" });
});

after(async () => {
  await pool?.end();
  await server?.stop();
  await engine?.close();
});

const transaction = async (work) => {
  const client = await acquire();
  try {
    await client.begin();
    const result = await work(client);
    await client.commit();
    return result;
  } catch (error) {
    await client.rollback();
    throw error;
  } finally {
    client.release();
  }
};

const future = () => new Date(Date.now() + 60_000);

test("registration: failed OTP attempt persists, successful verification transfers OTP ownership", async () => {
  const passwordHash = await hashPassword("TestPassword123!");
  const { pending, otp } = await transaction(async (client) => {
    await registration.lockEmail(client, "orm@example.test");
    const pending = await registration.createPendingUser({
      name: "Test User", email: "orm@example.test", mobile: null, passwordHash, expiresAt: future(),
    }, client);
    const otpHash = hashOtp({ otp: "123456", ownerId: pending.id, purpose: "registration" });
    const otp = await registration.createRegistrationOtp({
      pendingUserId: pending.id, otpHash, expiresAt: future(),
    }, client);
    return { pending, otp };
  });
  await assert.rejects(registrationService.verifyRegistration({ verificationId: otp.otp_id, otp: "000000" }));
  const [attempt] = await db.select().from(schema.otpVerifications).where(eq(schema.otpVerifications.otpId, otp.otp_id));
  assert.equal(attempt.attempts, 1);
  user = await registrationService.verifyRegistration({ verificationId: otp.otp_id, otp: "123456" });
  assert.equal(user.email, pending.email);
  assert.equal(await registration.findUserByMobile(null), null);
  assert.equal((await login.findUserByEmail("ORM@EXAMPLE.TEST")).id, user.id);
  const [verified] = await db.select().from(schema.otpVerifications).where(eq(schema.otpVerifications.otpId, otp.otp_id));
  assert.equal(verified.pendingUserId, null);
  assert.equal(verified.userId, user.id);
  assert.ok(verified.verifiedAt instanceof Date);
});

test("Google authentication: create and link users with correct role and row locks", async () => {
  await transaction(async (client) => {
    const googleUser = await google.createGoogleUser({
      name: "Google User", email: "google@example.test", googleId: "google-1", profilePicture: null,
    }, client);
    assert.ok(googleUser.role_id);
    assert.equal((await google.findUserByGoogleIdForUpdate("google-1", client)).id, googleUser.id);
    assert.equal((await google.findUserByEmailForUpdate("GOOGLE@EXAMPLE.TEST", client)).id, googleUser.id);
    const linked = await google.linkGoogleAccount({ userId: user.id, googleId: "google-2" }, client);
    assert.equal(linked.auth_provider, "both");
    assert.equal(linked.id, user.id);
  });
});

test("session middleware, rotation and logout preserve dates and revocation", async () => {
  const deviceId = randomUUID();
  session = await transaction(async (client) => {
    await login.revokeSameDeviceSession({ userId: user.id, deviceId }, client);
    return login.createSession({
      userId: user.id, refreshTokenHash: tokenHash("original-token"), expiresAt: future(),
      deviceId, deviceName: "Test device", platform: "web", ipAddress: "127.0.0.1", userAgent: "test",
    }, client);
  });
  assert.ok(session.expires_at instanceof Date);
  const access = generateAccessToken({ userId: user.id, sessionId: session.session_id });
  const req = { get: () => `Bearer ${access}` };
  let nextCalled = false;
  await authenticate(req, {}, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(req.user.id, user.id);
  assert.equal(req.user.role, "user");
  const rotated = await refreshService.refreshSession({ refreshToken: "original-token" });
  assert.ok(rotated.refreshToken);
  await assert.rejects(refreshService.refreshSession({ refreshToken: "original-token" }));
  await logout.revokeCurrentSession({ userId: user.id, sessionId: session.session_id });
  await assert.rejects(refreshService.refreshSession({ refreshToken: rotated.refreshToken }));
  await assert.rejects(authenticate(req, {}, () => {}));
});

test("expired refresh session is revoked even though the API throws", async () => {
  const expired = await transaction((client) => login.createSession({
    userId: user.id, refreshTokenHash: tokenHash("expired-token"), expiresAt: new Date(Date.now() - 1000),
    deviceId: randomUUID(), platform: "web",
  }, client));
  await assert.rejects(refreshService.refreshSession({ refreshToken: "expired-token" }));
  const [row] = await db.select().from(schema.userSessions).where(eq(schema.userSessions.sessionId, expired.session_id));
  assert.equal(row.revokedReason, "expired");
});

test("forgot password repositories: OTP, reset token, row locks and session revocation", async () => {
  await transaction(async (client) => {
    await forgot.lockEmail(client, user.email);
    assert.equal((await forgot.findUserByEmail(user.email, client)).id, user.id);
    const otp = await forgot.createForgotPasswordOtp({ userId: user.id, otpHash: "hash", expiresAt: future() }, client);
    assert.equal(await forgot.countForgotPasswordOtpsSince(user.id, new Date(0), client), 1);
    assert.equal((await forgot.findLatestForgotPasswordOtp(user.id, client)).otp_id, otp.otp_id);
    assert.equal((await forgot.getForgotPasswordOtpForUpdate(user.id, client)).otp_id, otp.otp_id);
    assert.equal((await forgot.incrementOtpAttempts(otp.otp_id, client)).attempts, 1);
    await forgot.markOtpVerified(otp.otp_id, client);
    await forgot.expireActiveForgotPasswordOtps(user.id, client);
    await forgot.revokeActiveResetSessions(user.id, client);
    const reset = await forgot.createResetSession({ userId: user.id, tokenHash: "reset-hash", expiresAt: future() }, client);
    assert.equal((await forgot.findResetSessionByTokenHash("reset-hash", client)).id, reset.id);
    assert.equal((await forgot.getResetSessionForUpdate("reset-hash", client)).id, reset.id);
    await forgot.updateUserPassword({ userId: user.id, passwordHash: "updated-hash" }, client);
    await forgot.consumeResetSession(reset.id, client);
    await forgot.revokeOtherResetSessions({ userId: user.id, currentSessionId: reset.id }, client);
    assert.ok((await forgot.findResetSessionByTokenHash("reset-hash", client)).consumed_at instanceof Date);
  });
  await logout.revokeAllSessions(user.id);
});

test("course CRUD: pricing strings, JSON arrays, joins, filters, publish and archive", async () => {
  const input = {
    title: "Drawing", shortDescription: "Learn to draw", thumbnailUrl: "https://example.test/course.png",
    visibility: "public", isFree: false, priceAmount: 50000, salePriceAmount: 40000,
    currency: "INR", accessType: "lifetime",
  };
  ({ course } = await adminService.createAdminCourse({ input, adminUserId: user.id }));
  assert.equal(course.price_amount, "50000");
  assert.ok(course.created_at instanceof Date);
  assert.equal((await publicCourses.findPublicCourses()).length, 0);
  const details = await adminService.updateAdminCourseDetails({ courseId: course.id,
    input: { description: "Course description", courseIncludes: ["Video", "PDF"], whatYouWillLearn: ["Sketch"], category: "Art" } });
  assert.deepEqual(details.course_includes, ["Video", "PDF"]);
  await adminService.updateAdminCourse({ courseId: course.id, input: { salePriceAmount: 30000 } });
  const published = await adminService.publishAdminCourse({ courseId: course.id });
  assert.equal(published.status, "published");
  const list = await publicCourses.findPublicCourses();
  assert.equal(list.length, 1);
  assert.equal(list[0].sale_price_amount, "30000");
  assert.deepEqual(list[0].course_includes, ["Video", "PDF"]);
  const detail = await publicCourses.findPublicCourseBySlug(course.slug);
  assert.equal(detail.id, course.id);
  assert.ok(detail.published_at instanceof Date);
  assert.equal(await publicCourses.findPublicCourseBySlug("missing"), null);
  const page = await admin.listAdminCourses({ page: 1, limit: 10, status: "published", search: "draw" });
  assert.equal(page.total, 1);
  assert.equal(page.courses[0].created_by_name, user.name);
  assert.equal((await admin.getAdminCourseById(course.id)).detail_id, details.id);
  const archived = await adminService.archiveAdminCourse({ courseId: course.id });
  assert.equal(archived.status, "archived");
  assert.equal(await publicCourses.findPublicCourseBySlug(course.slug), null);
});

test("transaction rollback removes changes and returns pooled connection", async () => {
  const client = await acquire();
  const id = randomUUID();
  try {
    await client.begin();
    await client.insert(schema.roles).values({ id, name: "Rollback", slug: "rollback" });
    await client.rollback();
  } finally {
    client.release();
  }
  assert.equal((await db.select().from(schema.roles).where(eq(schema.roles.id, id))).length, 0);
});
