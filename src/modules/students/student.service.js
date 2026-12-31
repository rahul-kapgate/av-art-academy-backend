import { sql } from "drizzle-orm";
import AppError from "../../utils/AppError.js";

// The user role is the student identity. Never return password hashes, Google IDs,
// refresh tokens or pending registrations. All inputs are bound SQL parameters.
const rows = async (tx, statement) => (await tx.execute(statement)).rows;
const studentScope = sql`FROM users u JOIN roles r ON r.id=u.role_id`;
const studentFields = sql`u.id, u.name, u.email, u.mobile,
  u.account_status AS "accountStatus", u.auth_provider AS "authProvider",
  u.created_at AS "createdAt"`;
const activeAccess = now => sql`u.account_status='active' AND e.status='active'
  AND e.starts_at <= ${now.toISOString()}::timestamptz
  AND (e.expires_at IS NULL OR e.expires_at > ${now.toISOString()}::timestamptz)
  AND c.status='published'`;
const accessExists = now => sql`EXISTS (SELECT 1 FROM course_enrollments e
  JOIN courses c ON c.id=e.course_id WHERE e.user_id=u.id AND ${activeAccess(now)})`;
const enrollmentCounts = now => sql`
  (SELECT count(*)::int FROM course_enrollments e WHERE e.user_id=u.id) AS "enrollmentCount",
  (SELECT count(*)::int FROM course_enrollments e JOIN courses c ON c.id=e.course_id
    WHERE e.user_id=u.id AND ${activeAccess(now)}) AS "activeAccessCount"`;
function filters(query, now) {
  const parts = [sql`r.slug='user'`];
  if (query.search) parts.push(sql`(strpos(lower(u.name), lower(${query.search}))>0
    OR strpos(lower(u.email), lower(${query.search}))>0
    OR strpos(coalesce(u.mobile,''), ${query.search})>0)`);
  if (query.accountStatus) parts.push(sql`u.account_status=${query.accountStatus}`);
  if (query.courseId) parts.push(sql`EXISTS (SELECT 1 FROM course_enrollments e
    WHERE e.user_id=u.id AND e.course_id=${query.courseId})`);
  if (query.enrollmentStatus === "enrolled") parts.push(sql`EXISTS (SELECT 1 FROM course_enrollments e WHERE e.user_id=u.id)`);
  if (query.enrollmentStatus === "not_enrolled") parts.push(sql`NOT EXISTS (SELECT 1 FROM course_enrollments e WHERE e.user_id=u.id)`);
  if (query.enrollmentStatus === "active_access") parts.push(query.courseId
    ? sql`EXISTS (SELECT 1 FROM course_enrollments e JOIN courses c ON c.id=e.course_id WHERE e.user_id=u.id AND e.course_id=${query.courseId} AND ${activeAccess(now)})`
    : accessExists(now));
  if (query.from) parts.push(sql`u.created_at >= (${query.from}::date::timestamp AT TIME ZONE 'Asia/Kolkata')`);
  if (query.to) parts.push(sql`u.created_at < ((${query.to}::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata')`);
  return sql.join(parts, sql` AND `);
}
const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" };
export function createStudentService(database, { environment, clock = () => new Date() }) {
  if (!["test", "live"].includes(environment)) throw new Error("Invalid payment environment.");
  return {
    async list(query) {
      const now = clock(), where = filters(query, now);
      return database.transaction(async tx => {
        const [{total}] = await rows(tx, sql`SELECT count(*)::int AS total ${studentScope} WHERE ${where}`);
        const students = await rows(tx, sql`SELECT ${studentFields}, ${enrollmentCounts(now)}
          ${studentScope} WHERE ${where} ORDER BY u.created_at DESC, u.id ASC
          LIMIT ${query.limit} OFFSET ${(query.page-1)*query.limit}`);
        return { students, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total/query.limit) } };
      }, snapshot);
    },
    async stats() {
      const now = clock();
      return (await rows(database, sql`SELECT count(*)::int AS "totalStudents",
        count(*) FILTER (WHERE u.account_status='active')::int AS "activeAccounts",
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM course_enrollments e WHERE e.user_id=u.id))::int AS "enrolledStudents",
        count(*) FILTER (WHERE ${accessExists(now)})::int AS "activeAccessStudents"
        ${studentScope} WHERE r.slug='user'`))[0];
    },
    async detail(id) {
      const now = clock();
      return database.transaction(async tx => {
        const [student] = await rows(tx, sql`SELECT ${studentFields}, ${enrollmentCounts(now)},
          u.deletion_scheduled_at AS "deletionScheduledAt"
          ${studentScope} WHERE r.slug='user' AND u.id=${id}`);
        if (!student) throw new AppError("Student not found.", 404);
        // Confirmed orders only. Net collections exclude unsuccessful transactions
        // and subtract successful refunds. Outstanding is calculated per order,
        // so overpayment on one course cannot hide another course's balance.
        const [financial] = await rows(tx, sql`
          WITH order_totals AS (
            SELECT o.final_amount_paise,
              coalesce(sum(CASE WHEN p.transaction_type='collection' THEN p.amount_paise
                WHEN p.transaction_type='refund' THEN -p.amount_paise ELSE 0 END),0) AS paid
            FROM enrollment_orders o JOIN course_enrollments e ON e.id=o.enrollment_id
            LEFT JOIN payments p ON p.order_id=o.id AND p.environment=o.environment AND p.status='succeeded'
            WHERE e.user_id=${id} AND o.status='confirmed' AND o.environment=${environment}
            GROUP BY o.id,o.final_amount_paise
          )
          SELECT coalesce(sum(paid),0)::text AS "paidPaise",
            coalesce(sum(greatest(0,final_amount_paise-paid)),0)::text AS "outstandingPaise"
          FROM order_totals`);
        const [tests] = await rows(tx, sql`SELECT
          (SELECT count(*)::int FROM mock_test_attempts WHERE attempt_type='course' AND user_id=${id} AND status IN ('submitted','expired')) AS "mock",
          (SELECT count(*)::int FROM pyq_test_attempts WHERE user_id=${id} AND status IN ('submitted','expired')) AS "pyq",
          (SELECT count(*)::int FROM live_test_attempts WHERE user_id=${id} AND status IN ('submitted','expired')) AS "live"`);
        return { student, summary: { ...financial, paymentEnvironment: environment, completedTests: tests } };
      }, snapshot);
    },
  };
}
