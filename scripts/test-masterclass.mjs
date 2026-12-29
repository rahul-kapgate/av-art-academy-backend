import { test } from "node:test";
import assert from "node:assert/strict";
import * as v from "../src/modules/masterclass/masterclass.validation.js";

const input = {
  title: "Still Life", instructorName: "Vickey Sir", language: "Hindi & English",
  isFree: false, priceAmount: "499", salePriceAmount: 399,
  startsAt: "2027-01-10T11:00:00+05:30", endsAt: "2027-01-10T13:00:00+05:30",
  meetingProvider: "google_meet", meetingUrl: "https://meet.google.com/example",
};
const validated = values => {
  const row = v.parse(v.createInput, { ...input, ...values });
  return { ...row, registrationClosesAt: row.registrationClosesAt ?? row.startsAt };
};

test("prices use whole rupees; timestamps with offsets are normalized", () => {
  const row = validated();
  assert.equal(row.priceAmount, 499n);
  assert.equal(row.salePriceAmount, 399n);
  assert.equal(row.startsAt.toISOString(), "2027-01-10T05:30:00.000Z");
  v.validateConfiguration(row);
});
test("invalid free/paid prices and discounts are rejected", () => {
  for (const values of [{ isFree: true }, { priceAmount: 0 }, { salePriceAmount: 500 }, { salePriceAmount: 0 }]) {
    assert.throws(() => v.validateConfiguration(validated(values)), { statusCode: 400 });
  }
  v.validateConfiguration(validated({ isFree: true, priceAmount: 0, salePriceAmount: null }));
  assert.throws(() => validated({ priceAmount: 49.5 }), { statusCode: 400 });
});
test("schedule, cutoff and replay access expiry are validated", () => {
  for (const values of [{ endsAt: input.startsAt }, { registrationClosesAt: input.endsAt }, { accessEndAt: input.endsAt }]) {
    assert.throws(() => v.validateConfiguration(validated(values)), { statusCode: 400 });
  }
  assert.throws(() => validated({ startsAt: "2027-01-10T11:00:00" }), { statusCode: 400 });
});
test("meeting configuration requires a valid HTTPS pair", () => {
  for (const meetingUrl of ["http://example.com", "javascript:alert(1)", "https://user:password@example.com"]) {
    assert.throws(() => validated({ meetingUrl }), { statusCode: 400 });
  }
  assert.throws(() => v.validateConfiguration(validated({ meetingProvider: null })), { statusCode: 400 });
  v.validateConfiguration(validated({ meetingProvider: null, meetingUrl: null }));
});
test("status, image URL, ownership, and empty updates cannot be injected", () => {
  for (const body of [{ status: "published" }, { thumbnailUrl: "https://example.com/a.webp" }, { createdBy: "admin" }, {}]) {
    assert.throws(() => v.parse(v.updateInput, body), { statusCode: 400 });
  }
});
test("publish requires actual content and uploaded image metadata", () => {
  const row = validated();
  assert.throws(() => v.validatePublish(row), { statusCode: 400 });
  v.validatePublish({ ...row, shortDescription: "Short", description: "Long", thumbnailUrl: "image", bannerUrl: "image" });
});
test("session state uses server time and persisted cancellation", () => {
  const row = { ...validated(), status: "published" };
  assert.equal(v.sessionState(row, new Date(row.startsAt.getTime() - 1)), "upcoming");
  assert.equal(v.sessionState(row, row.startsAt), "live");
  assert.equal(v.sessionState(row, row.endsAt), "completed");
  assert.equal(v.sessionState({ ...row, status: "cancelled" }, row.startsAt), "cancelled");
});

test("admin route denies anonymous and student access; detail is not cacheable", async () => {
  // Isolated stub configuration: no database connections or provider calls.
  Object.assign(process.env, {
    NODE_ENV: "production", DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused",
    JWT_SECRET: "unit-test-only-secret", RESEND_API_KEY: "unit-test-only", RESEND_FROM_EMAIL: "test@example.invalid",
    OTP_HMAC_SECRET: "unit-test-only", GOOGLE_WEB_CLIENT_ID: "unit-test-only",
    GOOGLE_CLIENT_SECRET: "unit-test-only", IMAGEKIT_PRIVATE_KEY: "unit-test-only",
    IMAGEKIT_PUBLIC_KEY: "unit-test-only", IMAGEKIT_URL_ENDPOINT: "https://example.invalid",
  });
  const [{ createMasterclassRoutes }, { default: express }, { default: request }, { default: AppError }] =
    await Promise.all([import("../src/modules/masterclass/masterclass.routes.js"), import("express"), import("supertest"), import("../src/utils/AppError.js")]);
  const id = "b15cba36-a1eb-4bc8-80d3-01af2c92d298";
  let calls = 0;
  const service = {
    detail: async () => { calls++; return { id, meetingUrl: "https://meet.google.com/example" }; },
    update: async () => { throw new Error("private database parameters: https://meet.google.com/example"); },
  };
  const app = express();
  app.use(express.json());
  app.use("/masterclasses", createMasterclassRoutes(service, (req, res, next) => {
    const role = req.get("x-role");
    if (!role) throw new AppError("Authentication required.", 401);
    req.user = { id, role };
    next();
  }));
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
  await request(app).get("/masterclasses/" + id).expect(401);
  await request(app).get("/masterclasses/" + id).set("x-role", "user").expect(403);
  assert.equal(calls, 0);
  const result = await request(app).get("/masterclasses/" + id).set("x-role", "admin").expect(200);
  assert.equal(result.headers["cache-control"], "no-store");
  assert.equal(result.body.data.masterclass.meetingUrl, "https://meet.google.com/example");
  const invalid = await request(app).patch("/masterclasses/" + id).set("x-role", "admin").send({ meetingUrl: "https://meet.google.com/example" }).expect(500);
  assert.equal(invalid.body.message, "Masterclass request failed. Please try again.");
  assert.equal(invalid.text.includes("meet.google.com"), false);
});
