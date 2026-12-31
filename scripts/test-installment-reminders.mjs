// Optional isolated DB: npm install --no-save --package-lock=false @electric-sql/pglite
// Run: node scripts/test-installment-reminders.mjs. No live DB or emails.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { users, roles, courses, courseEnrollments, enrollmentOrders, installments, payments, installmentReminders } from "../src/db/schema.js";
import { processInstallmentReminders } from "../src/modules/payments/installment-reminders.js";

const pg = new PGlite();
const db = drizzle(pg);
try {
  for (const f of readdirSync("migrations").filter(f => f.endsWith(".sql")).sort()) {
    await pg.exec(readFileSync("migrations/" + f, "utf8"));
  }
  const [role] = await db.select().from(roles);
  const [admin] = await db.insert(users).values({ name: "Admin", email: "admin@example.invalid", roleId: role.id }).returning();
  const [course] = await db.insert(courses).values({ title: "Drawing", slug: "drawing", isFree: false, priceAmount: 2000n, createdBy: admin.id }).returning();
  async function create(label, { dueDate = "2027-01-10", environment = "live", accountStatus = "active", revoked = false, cancelled = false } = {}) {
    const [user] = await db.insert(users).values({ name: label, email: label + "@example.invalid", roleId: role.id, accountStatus }).returning();
    const [enrollment] = await db.insert(courseEnrollments).values({
      userId: user.id, courseId: course.id, source: "manual",
      ...(revoked ? { status: "revoked", revokedAt: new Date(), revocationReason: "Test" } : { status: "pending" }),
    }).returning();
    const [order] = await db.insert(enrollmentOrders).values({
      enrollmentId: enrollment.id, source: "manual", collectionMode: "installments",
      environment, status: cancelled ? "cancelled" : "confirmed", confirmedAt: cancelled ? null : new Date(),
      listPricePaise: 200000n, finalAmountPaise: 200000n,
    }).returning();
    const [installment] = await db.insert(installments).values([
      { orderId: order.id, installmentNumber: 1, amountPaise: 100000n, dueDate },
      { orderId: order.id, installmentNumber: 2, amountPaise: 100000n, dueDate: "2027-02-10" },
    ]).returning();
    return { installment, order, user };
  }
  const payment = (item, amountPaise, status = "succeeded") => db.insert(payments).values({
    orderId: item.order.id, installmentId: item.installment.id, environment: item.order.environment,
    transactionType: "collection", provider: "offline", method: "cash", status, amountPaise,
    settledAt: status === "succeeded" ? new Date() : null,
  });
  const unpaid = await create("unpaid");
  const partial = await create("partial");
  const paid = await create("paid");
  const justPaid = await create("just-paid");
  const processing = await create("processing");
  await payment(partial, 25000n);
  await payment(paid, 100000n);
  await payment(processing, 100000n, "pending");
  await create("today", { dueDate: "2027-01-11" });
  await create("old", { dueDate: "2027-01-09" });
  await create("test", { environment: "test" });
  await create("revoked", { revoked: true });
  await create("suspended", { accountStatus: "suspended" });
  await create("cancelled", { cancelled: true });
  const sent = [];
  const clock = () => new Date("2027-01-10T18:30:00Z"); // Jan 11, midnight IST
  let fail = true;
  const options = {
    environment: "live", clock, pause: async () => {},
    sendReminder: async r => {
      if (r.id === unpaid.installment.id && fail) throw new Error("mock mail failure");
      sent.push(r);
    },
  };
  const dry = await processInstallmentReminders(pg, options);
  assert.equal(dry.due, 3);
  assert.equal(sent.length, 0);
  assert.equal((await db.select().from(installmentReminders)).length, 0);
  assert.equal((await processInstallmentReminders(pg, { ...options, environment: "test" })).due, 1);
  await assert.rejects(processInstallmentReminders(pg, { ...options, environment: "test", send: true }), /live payment environment/);

  // Simulate a payment being recorded between the initial scan and the recheck.
  const client = { query: async (sql, params) => {
    const result = await pg.query(sql, params);
    if (sql.includes("from installments i") && params[2] === null) await payment(justPaid, 100000n);
    return result;
  }};
  const first = await processInstallmentReminders(client, { ...options, send: true });
  assert.deepEqual([first.due, first.sent, first.skipped, first.failed], [3, 1, 1, 1]);
  assert.equal(sent[0].id, partial.installment.id);
  assert.equal(sent[0].outstandingPaise, "75000");
  assert.equal(sent[0].paidPaise, "25000");
  fail = false;
  const second = await processInstallmentReminders(pg, { ...options, send: true });
  assert.equal(second.sent, 1);
  assert.equal(sent[1].id, unpaid.installment.id);
  assert.equal((await processInstallmentReminders(pg, { ...options, send: true })).sent, 0);
  assert.equal((await db.select().from(installmentReminders)).length, 2);
  // An installment rescheduled to a new due date qualifies on the next day.
  await db.update(installments).set({ dueDate: "2027-01-11" }).where(eq(installments.id, partial.installment.id));
  const rescheduled = await processInstallmentReminders(pg, {
    ...options, send: true, clock: () => new Date("2027-01-11T18:30:00Z"),
  });
  assert.equal(rescheduled.sent, 2); // rescheduled partial + yesterday's new installment
  assert.equal(sent.filter(r => r.id === partial.installment.id).length, 2);
  console.log("PASS: migrations, IST next-day cutoff, ledger balances, inactive/cancelled/test exclusion, dry run, payment recheck, failed email retry, deduplication, rescheduling");
} finally {
  await pg.close();
}
