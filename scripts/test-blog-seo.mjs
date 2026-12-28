import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";

// Isolated route tests never connect to a real database or storage provider.
for (const key of ["DATABASE_URL","JWT_SECRET","RESEND_API_KEY","RESEND_FROM_EMAIL","OTP_HMAC_SECRET","GOOGLE_WEB_CLIENT_ID","GOOGLE_CLIENT_SECRET","IMAGEKIT_PRIVATE_KEY","IMAGEKIT_PUBLIC_KEY","IMAGEKIT_URL_ENDPOINT"]) {
  process.env[key] = "isolated-test";
}
process.env.NODE_ENV = "test";
const { createBlogRoutes } = await import("../src/modules/blog/blog.routes.js");

function appWith(service) {
  const app = express();
  app.use("/blogs", createBlogRoutes(service).publicRoutes);
  app.use((err, req, res, next) => res.status(err.statusCode || 500).end());
  return app;
}
test("HEAD checks published status only and returns no body, never reads detail", async () => {
  const seen = [];
  const app = appWith({
    publishedExists: async slug => { seen.push(slug); return slug === "published"; },
    publicDetail: () => assert.fail("HEAD must not fetch full article"),
  });
  for (const [slug, status] of [["published",200],["draft",404],["archived",404],["missing",404],["INVALID",404]]) {
    await request(app).head("/blogs/" + slug).expect(status).expect("Cache-Control", "no-store")
      .expect(res => assert.ok(!res.text));
  }
  assert.deepEqual(seen, ["published","draft","archived","missing"]);
});
test("database outages are not reported as 404", async () => {
  const app = appWith({publishedExists: async () => { throw new Error("db offline"); }});
  await request(app).head("/blogs/article").expect(500);
});
