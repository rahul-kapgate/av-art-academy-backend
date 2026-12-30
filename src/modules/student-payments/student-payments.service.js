import {masterclasses} from "../../db/schema.js";
import { and, asc, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { courseEnrollments as enrollments, courses, enrollmentOrders as orders, installments, payments, users } from "../../db/schema.js";
import AppError from "../../utils/AppError.js";
import { receiptNumber, summarizeAccount, summarizeOrder } from "./student-payments.summary.js";

const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" };
const serialize = value => JSON.parse(JSON.stringify(value, (_key, v) => typeof v === "bigint" ? v.toString() : v));
const courseFields = { id:sql`coalesce(${courses.id},${masterclasses.id})`, title:sql`coalesce(${courses.title},${masterclasses.title})`, slug:sql`coalesce(${courses.slug},${masterclasses.slug})`, status:sql`coalesce(${courses.status},${masterclasses.status})` };

export function createStudentPaymentsService(database, { environment, clock = () => new Date() }) {
  // Every query is scoped to the signed-in student and this payment environment.
  const own = userId => and(eq(enrollments.userId, userId), eq(orders.environment, environment));
  const settled = userId => and(own(userId), eq(payments.status, "succeeded"));
  const ledger = (tx, fields) => tx.select(fields).from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .innerJoin(enrollments, eq(enrollments.id, orders.enrollmentId))
    .leftJoin(courses,eq(courses.id, enrollments.courseId)).leftJoin(masterclasses,eq(masterclasses.id,enrollments.masterclassId))
    .leftJoin(installments, eq(installments.id, payments.installmentId));
  const present = ({ payment, course, installmentNumber }) => ({
    id: payment.id, orderId: payment.orderId, course, installmentNumber,
    type: payment.transactionType, provider: payment.provider, method: payment.method,
    amountPaise: payment.amountPaise, currency: payment.currency, paidAt: payment.settledAt,
    reference: payment.transactionType === "refund" ? payment.gatewayRefundId : payment.gatewayPaymentId ?? payment.offlineReference,
    receiptNumber: payment.transactionType === "collection" ? receiptNumber(payment.id, payment.settledAt) : null,
  });
  return {
    async overview(userId) {
      const now = clock();
      return serialize(await database.transaction(async tx => {
        const rows = await tx.select({ order: orders, enrollment: enrollments, course: courseFields }).from(orders)
          .innerJoin(enrollments, eq(enrollments.id, orders.enrollmentId))
          .leftJoin(courses,eq(courses.id, enrollments.courseId)).leftJoin(masterclasses,eq(masterclasses.id,enrollments.masterclassId))
          .where(and(own(userId), ne(orders.status, "cancelled"))).orderBy(desc(orders.createdAt), asc(orders.id));
        const ids = rows.map(row => row.order.id);
        const plans = ids.length ? await tx.select().from(installments).where(inArray(installments.orderId, ids))
          .orderBy(asc(installments.installmentNumber)) : [];
        const entries = ids.length ? await tx.select().from(payments)
          .where(and(inArray(payments.orderId, ids), eq(payments.status, "succeeded"))) : [];
        const list = rows.map(row => summarizeOrder(row, plans.filter(item => item.orderId === row.order.id),
          entries.filter(item => item.orderId === row.order.id), now));
        return { summary: summarizeAccount(list), orders: list };
      }, snapshot));
    },
    // Completed payments and refunds only. An unfinished checkout is shown on its order.
    async transactions(userId, { page, limit }) {
      return serialize(await database.transaction(async tx => {
        const [{ total }] = await ledger(tx, { total: count() }).where(settled(userId));
        const rows = await ledger(tx, { payment: payments, course: courseFields, installmentNumber: installments.installmentNumber })
          .where(settled(userId)).orderBy(desc(payments.settledAt), desc(payments.createdAt), asc(payments.id))
          .limit(limit).offset((page - 1) * limit);
        return { transactions: rows.map(present), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
      }, snapshot));
    },
    async receipt(userId, paymentId) {
      const refund = alias(payments, "refund");
      return serialize(await database.transaction(async tx => {
        const [row] = await ledger(tx, {
          payment: payments, course: courseFields, installmentNumber: installments.installmentNumber,
          orderTotalPaise: orders.finalAmountPaise, student: { name: users.name, email: users.email },
        }).innerJoin(users, eq(users.id, enrollments.userId))
          .where(and(settled(userId), eq(payments.id, paymentId), eq(payments.transactionType, "collection")));
        if (!row) throw new AppError("Receipt not found.", 404);
        const [{ refundedPaise }] = await tx.select({
          refundedPaise: sql`coalesce(sum(${refund.amountPaise}),0)::text`,
        }).from(refund).where(and(eq(refund.originalPaymentId, paymentId), eq(refund.transactionType, "refund"), eq(refund.status, "succeeded")));
        return { ...present(row), student: row.student, orderTotalPaise: row.orderTotalPaise, refundedPaise, testMode: environment === "test" };
      }, snapshot));
    },
  };
}
