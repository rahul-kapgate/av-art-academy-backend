import { sql } from "drizzle-orm";
import { indiaToday } from "../enrollment/enrollment.pricing.js";

const timestamp = now => now.toISOString();
const netAmount = sql`CASE WHEN p.transaction_type='refund' THEN -p.amount_paise ELSE p.amount_paise END`;

// Use the same settled-ledger and inclusive IST due-day rules as the installment list.
// Cancelled orders are not collectible. Revoking access does not cancel a manual order.
function overdueTotals(environment, today) {
  return sql`
    SELECT count(*)::int AS "overdueInstallments",
      coalesce(sum(balance),0)::text AS "overduePaise"
    FROM (
      SELECT i.id, greatest(0,i.amount_paise-coalesce(sum(${netAmount}),0)) AS balance
      FROM installments i JOIN enrollment_orders o ON o.id=i.order_id
      LEFT JOIN payments p ON p.installment_id=i.id AND p.order_id=o.id
        AND p.environment=o.environment AND p.status='succeeded'
      WHERE o.environment=${environment} AND o.source='manual' AND o.status='confirmed'
        AND i.due_date<${today}::date
      GROUP BY i.id,i.amount_paise
    ) due
    WHERE balance>0`;
}

export function createDashboardService(database, { environment, clock = () => new Date() }) {
  if (!["test","live"].includes(environment)) throw new Error("Invalid payment environment.");
  return {
    async overview() {
      const now = clock(), asOf = timestamp(now), today = indiaToday(now);
      // A single SQL statement gives a consistent point-in-time aggregate, without
      // loading individual students or payment records into Node.js memory.
      const [data] = (await database.execute(sql`
        WITH
        order_balances AS (
          SELECT o.id, greatest(0,o.final_amount_paise-coalesce(sum(${netAmount}),0)) AS balance
          FROM enrollment_orders o
          LEFT JOIN payments p ON p.order_id=o.id AND p.environment=o.environment AND p.status='succeeded'
          WHERE o.environment=${environment} AND o.status='confirmed' AND o.source='manual'
          GROUP BY o.id,o.final_amount_paise
        ),
        month_ledger AS (
          SELECT coalesce(sum(${netAmount}),0)::text AS "monthRevenuePaise"
          FROM payments p
          WHERE p.environment=${environment} AND p.status='succeeded'
            AND p.settled_at >= (date_trunc('month', ${asOf}::timestamptz AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')
            AND p.settled_at <= ${asOf}::timestamptz
        ),
        overdue AS (${overdueTotals(environment,today)})
        SELECT
          (SELECT count(*)::int FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='user') AS "totalStudents",
          (SELECT count(*)::int FROM course_enrollments e
            JOIN users u ON u.id=e.user_id JOIN roles r ON r.id=u.role_id
            JOIN courses c ON c.id=e.course_id
            WHERE r.slug='user' AND u.account_status='active' AND c.status='published'
              AND e.status='active' AND e.starts_at<=${asOf}::timestamptz
              AND (e.expires_at IS NULL OR e.expires_at>${asOf}::timestamptz)) AS "activeEnrollments",
          (SELECT count(*)::int FROM courses WHERE status='published') AS "publishedCourses",
          (SELECT coalesce(sum(balance),0)::text FROM order_balances) AS "outstandingPaise",
          month_ledger."monthRevenuePaise", overdue."overdueInstallments", overdue."overduePaise"
        FROM month_ledger CROSS JOIN overdue
      `)).rows;
      return { ...data, paymentEnvironment: environment, currency: "INR",
        month: today.slice(0,7), asOf };
    },
    async attention() {
      const now = clock(), asOf = timestamp(now), today = indiaToday(now);
      const upcomingUntil = new Date(now.getTime()+7*24*60*60*1000).toISOString();
      const [data] = (await database.execute(sql`
        WITH overdue AS (${overdueTotals(environment,today)})
        SELECT overdue."overdueInstallments", overdue."overduePaise",
          (SELECT count(*)::int FROM payments p JOIN enrollment_orders o ON o.id=p.order_id
            WHERE p.environment=${environment} AND p.status='pending'
              AND p.transaction_type='collection' AND o.status<>'cancelled') AS "pendingPayments",
          (SELECT count(*)::int FROM live_tests
            WHERE status='published' AND starts_at>${asOf}::timestamptz
              AND starts_at<=${upcomingUntil}::timestamptz) AS "upcomingLiveTests",
          (SELECT count(*)::int FROM courses WHERE status='draft') AS "draftCourses"
        FROM overdue
      `)).rows;
      return { ...data, paymentEnvironment: environment, currency: "INR", asOf, upcomingUntil };
    },
  };
}
