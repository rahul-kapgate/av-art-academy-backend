import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import { courses, roles, users, courseEnrollments } from "../src/db/schema.js";
const pg = new PGlite(),
  db = drizzle(pg);
globalThis.testDb = db;
registerHooks({
  load(url, context, next) {
    const source = url.endsWith("/config/database.js")
      ? "export const db=globalThis.testDb"
      : url.endsWith("/middlewares/authenticate.js")
        ? 'export function authenticate(req,res,next){req.user={id:req.get("uid"),role:req.get("role")};next()}'
        : url.endsWith("/storage/storage.service.js")
          ? 'export const createImageLocation=()=>({test:true}),createObjectLocation=createImageLocation,uploadFile=async()=>({}),readFile=async()=>Buffer.from("test"),deleteFile=async()=>{}'
          : null;
    return source
      ? { shortCircuit: true, format: "module", source }
      : next(url, context);
  },
});
for (const file of readdirSync("migrations")
  .filter((f) => f.endsWith(".sql"))
  .sort())
  await pg.exec(readFileSync("migrations/" + file, "utf8"));
const { admin, student } = await import("../src/modules/assessments/routes.js");
const app = express();
app.use(express.json());
app.use("/admin", admin);
app.use("/student/:course", student);
app.use((e, req, res, next) => {
  if (!e.statusCode) console.error(e);
  res.status(e.statusCode || 500).json({ message: e.message });
});
const [role] = await db.select().from(roles);
const [a, b] = await db
  .insert(users)
  .values(
    ["one", "two"].map((name) => ({
      name,
      email: name + "@example.invalid",
      passwordHash: "dummy",
      roleId: role.id,
    })),
  )
  .returning();
const [c] = await db
  .insert(courses)
  .values({
    title: "Test",
    slug: "test",
    status: "published",
    publishedAt: new Date(),
    createdBy: a.id,
    isFree: true,
  })
  .returning();
await db
  .insert(courseEnrollments)
  .values(
    [a, b].map((u) => ({
      userId: u.id,
      courseId: c.id,
      status: "active",
      source: "free",
      startsAt: new Date(1),
    })),
  );
const call = async (
  path,
  data,
  code = 200,
  user = a,
  role = path.startsWith("/admin") ? "admin" : "user",
  method = data === undefined ? "get" : "post",
) => {
  let r = request(app)[method](path).set({ uid: user.id, role });
  if (Buffer.isBuffer(data)) r = r.type("application/pdf");
  const out = await r.send(data);
  assert.equal(out.status, code, path + " " + out.text);
  return out.body.data;
};
const root = "/student/" + c.id;
await call(root, undefined, 403);
await call("/admin", undefined, 403, b, "user");
await pg.query(
  "insert into course_modules(course_id,module_id,is_enabled,display_order) select $1,id,true,6 from modules where slug='assessments'",
  [c.id],
);
const { id } = await call("/admin", {
  title: "Draw",
  category: "Art",
  instructions: "Draw a tree",
  minutes: 60,
  attempts: 1,
  criteria: [{ label: "Design", marks: 10 }],
});
const file = Buffer.from("%PDF-test");
await call("/admin/" + id + "/files", file);
await call("/admin/" + id + "/status", { status: "published" });
const { id: x } = await call(
  "/admin/courses/" + c.id + "/" + id,
  { enabled: true, due_at: null, position: 1 },
  200,
  a,
  "admin",
  "put",
);
const base = root + "/" + x;
const { id: s } = await call(base + "/start", {});
assert.equal((await call(base + "/start", {})).id, s);
const url = base + "/" + s;
await call(url + "/submit", {}, 409);
const f = await call(url + "/files", file);
await call(base + "/files/" + f.id, undefined, 404, b);
await call(url + "/submit", { note: "Drawing" });
await call(url + "/submit", {}, 404);
const [r] = await call("/admin/reviews/list");
const review = "/admin/reviews/" + s;
await call(review + "/begin", {});
await call(review + "/correction", file);
await call(url + "/correction", undefined, 404);
const publish = (mark) => ({
  status: "revision",
  feedback: "Try again",
  scores: { [r.criteria[0].id]: mark },
});
await call(review + "/publish", publish(11), 409);
await call(review + "/publish", publish(8));
assert.equal((await call(root))[0].history[0].result.score, 8);
assert.equal((await call(root, undefined, 200, b))[0].history.length, 0);
await call(url + "/correction", undefined, 404, b);
await call(url + "/correction");
const {id:second}=await call(base+"/start",{});
assert.notEqual(s,second);
assert.equal((await call("/admin/overview/counts")).revisions,1);
await pg.query("update assessment_submissions set deadline=now()-interval '1 second' where id=$1",[second]);
await call(base+"/"+second+"/files",file,409);
await call(base+"/start",{},409);
await pg.query("update course_assessments set due_at=now()-interval '1 second'");
await call(base+"/start",{},409,b);
await pg.query("update course_modules set is_enabled=false");
await call(url + "/correction", undefined, 403);
await pg.close();
console.log("Assessment workflow passed");
