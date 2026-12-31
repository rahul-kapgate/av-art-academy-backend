import { sql } from "drizzle-orm";

// Retain historical confirmed enrollment counts even when access is later revoked.
// A retry or renewal of the same enrollment must not count as a new enrollment.
const firstConfirmed = asOf => sql`
  SELECT DISTINCT ON (o.enrollment_id) o.enrollment_id, o.source, o.confirmed_at, o.id
  FROM enrollment_orders o
  WHERE o.status='confirmed' AND o.confirmed_at<=${asOf}::timestamptz
  ORDER BY o.enrollment_id, o.confirmed_at, o.id`;

const finished = (asOf, since) => sql`
  SELECT 'mock'::text AS type, a.id, a.user_id, a.course_id, a.completed_at, a.status,
    a.score, a.total_questions AS max_score
  FROM mock_test_attempts a WHERE a.attempt_type='course' AND a.status IN ('submitted','expired')
    AND a.completed_at>=${since}::timestamptz AND a.completed_at<=${asOf}::timestamptz
  UNION ALL
  SELECT 'pyq', a.id, a.user_id, a.course_id, a.completed_at, a.status, a.score, a.total_marks
  FROM pyq_test_attempts a WHERE a.status IN ('submitted','expired')
    AND a.completed_at>=${since}::timestamptz AND a.completed_at<=${asOf}::timestamptz
  UNION ALL
  SELECT 'live', a.id, a.user_id, a.course_id, a.completed_at, a.status, a.score, a.total_questions
  FROM live_test_attempts a JOIN live_tests t ON t.id=a.live_test_id
  WHERE a.status IN ('submitted','expired') AND t.status='published' AND t.ends_at<=${asOf}::timestamptz
    AND a.completed_at>=${since}::timestamptz AND a.completed_at<=${asOf}::timestamptz`;

const jsonRows = (table, ordering) => sql`coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY ${ordering}) FROM ${table} r),'[]'::jsonb)`;
const monthOf = column => sql`date_trunc('month', ${column} AT TIME ZONE 'Asia/Kolkata')::date`;
const monthStart = asOf => sql`date_trunc('month', ${asOf}::timestamptz AT TIME ZONE 'Asia/Kolkata')`;
const thirtyDaysBefore = now => new Date(now.getTime()-30*86400000).toISOString();

export function createDashboardInsights(database, {environment, clock=()=>new Date()}) {
  if (!['test','live'].includes(environment)) throw new Error('Invalid payment environment.');
  return {
    async analytics() {
      const asOf=clock().toISOString();
      const [data]=(await database.execute(sql`
        WITH months AS (
          SELECT generate_series(${monthStart(asOf)} - interval '5 months', ${monthStart(asOf)}, interval '1 month')::date AS month
        ), ledger AS (
          SELECT ${monthOf(sql`p.settled_at`)} AS month,
            coalesce(sum(p.amount_paise) FILTER (WHERE p.transaction_type='collection'),0) AS collected,
            coalesce(sum(p.amount_paise) FILTER (WHERE p.transaction_type='refund'),0) AS refunded
          FROM payments p WHERE p.environment=${environment} AND p.status='succeeded'
            AND p.settled_at >= ((${monthStart(asOf)} - interval '5 months') AT TIME ZONE 'Asia/Kolkata')
            AND p.settled_at<=${asOf}::timestamptz GROUP BY 1
        ), enrollments AS (
          SELECT ${monthOf(sql`f.confirmed_at`)} AS month, count(*)::int AS total,
            count(*) FILTER (WHERE f.source='free')::int AS free,
            count(*) FILTER (WHERE f.source='manual')::int AS manual,
            count(*) FILTER (WHERE f.source='purchase')::int AS purchase
          FROM (${firstConfirmed(asOf)}) f
          WHERE f.confirmed_at >= ((${monthStart(asOf)} - interval '5 months') AT TIME ZONE 'Asia/Kolkata')
          GROUP BY 1
        ), monthly AS (
          SELECT to_char(m.month,'YYYY-MM') AS month,
            coalesce(l.collected,0)::text AS "collectedPaise", coalesce(l.refunded,0)::text AS "refundedPaise",
            (coalesce(l.collected,0)-coalesce(l.refunded,0))::text AS "netRevenuePaise",
            coalesce(e.total,0)::int AS "newEnrollments", coalesce(e.free,0)::int AS free,
            coalesce(e.manual,0)::int AS manual, coalesce(e.purchase,0)::int AS purchase
          FROM months m LEFT JOIN ledger l USING(month) LEFT JOIN enrollments e USING(month)
        ) SELECT ${jsonRows(sql`monthly`,sql`r.month`)} AS months
      `)).rows;
      return {...data,asOf,paymentEnvironment:environment,currency:'INR'};
    },

    async activity() {
      const now=clock(),asOf=now.toISOString(),since=thirtyDaysBefore(now);
      const [data]=(await database.execute(sql`
        WITH recent_enrollments AS (
          SELECT f.id, e.user_id AS "studentId", u.name AS "studentName", c.id AS "courseId", c.title AS "courseTitle",
            f.source, f.confirmed_at AS "occurredAt"
          FROM (${firstConfirmed(asOf)}) f JOIN course_enrollments e ON e.id=f.enrollment_id
          JOIN courses c ON c.id=e.course_id LEFT JOIN users u ON u.id=e.user_id
          ORDER BY f.confirmed_at DESC,f.id DESC LIMIT 5
        ), recent_payments AS (
          SELECT p.id,e.user_id AS "studentId",u.name AS "studentName",c.id AS "courseId",c.title AS "courseTitle",
            p.transaction_type AS "transactionType",p.provider,p.amount_paise::text AS "amountPaise",p.settled_at AS "occurredAt"
          FROM payments p JOIN enrollment_orders o ON o.id=p.order_id JOIN course_enrollments e ON e.id=o.enrollment_id
          JOIN courses c ON c.id=e.course_id LEFT JOIN users u ON u.id=e.user_id
          WHERE p.environment=${environment} AND p.status='succeeded' AND p.settled_at<=${asOf}::timestamptz
          ORDER BY p.settled_at DESC,p.id DESC LIMIT 5
        ), student_events AS (
          SELECT 'registration'::text AS type,u.id,u.id AS user_id,NULL::uuid AS course_id,u.created_at AS occurred_at
          FROM users u JOIN roles r ON r.id=u.role_id WHERE r.slug='user'
            AND u.created_at BETWEEN ${since}::timestamptz AND ${asOf}::timestamptz
          UNION ALL
          SELECT f.type,f.id,f.user_id,f.course_id,f.completed_at FROM (${finished(asOf,since)}) f
          UNION ALL
          SELECT 'video',v.id,v.user_id,v.course_id,v.completed_at FROM video_lecture_progress v
          WHERE v.completed_at BETWEEN ${since}::timestamptz AND ${asOf}::timestamptz
        ), recent_activity AS (
          SELECT s.type,s.id,s.user_id AS "studentId",u.name AS "studentName",s.course_id AS "courseId",
            c.title AS "courseTitle",s.occurred_at AS "occurredAt"
          FROM student_events s LEFT JOIN users u ON u.id=s.user_id LEFT JOIN courses c ON c.id=s.course_id
          ORDER BY s.occurred_at DESC,s.type,s.id DESC LIMIT 5
        ) SELECT ${jsonRows(sql`recent_enrollments`,sql`r."occurredAt" DESC,r.id DESC`)} AS enrollments,
          ${jsonRows(sql`recent_payments`,sql`r."occurredAt" DESC,r.id DESC`)} AS payments,
          ${jsonRows(sql`recent_activity`,sql`r."occurredAt" DESC,r.type,r.id DESC`)} AS "studentActivity"
      `)).rows;
      return {...data,asOf,since,paymentEnvironment:environment,currency:'INR'};
    },

    async performance() {
      const now=clock(),asOf=now.toISOString(),since=thirtyDaysBefore(now);
      const [data]=(await database.execute(sql`
        WITH results AS (${finished(asOf,since)}),
        active_access AS (
          SELECT e.course_id,count(*)::int AS active
          FROM course_enrollments e JOIN users u ON u.id=e.user_id JOIN roles r ON r.id=u.role_id
          JOIN courses c ON c.id=e.course_id
          WHERE r.slug='user' AND u.account_status='active' AND c.status='published' AND e.status='active'
            AND e.starts_at<=${asOf}::timestamptz AND (e.expires_at IS NULL OR e.expires_at>${asOf}::timestamptz)
          GROUP BY e.course_id
        ), course_results AS (
          SELECT course_id,count(*)::int AS completed,round(avg(100.0*score/nullif(max_score,0)),1)::float8 AS average
          FROM results GROUP BY course_id
        ), revenue AS (
          SELECT e.course_id,sum(CASE WHEN p.transaction_type='refund' THEN -p.amount_paise ELSE p.amount_paise END)::text AS revenue
          FROM payments p JOIN enrollment_orders o ON o.id=p.order_id JOIN course_enrollments e ON e.id=o.enrollment_id
          WHERE p.environment=${environment} AND p.status='succeeded' AND p.settled_at BETWEEN ${since}::timestamptz AND ${asOf}::timestamptz
          GROUP BY e.course_id
        ), course_stats AS (
          SELECT c.id AS "courseId",c.title,c.status,coalesce(a.active,0)::int AS "activeEnrollments",
            coalesce(r.completed,0)::int AS "completedAttempts",r.average AS "averagePercentage",coalesce(v.revenue,'0') AS "netRevenuePaise"
          FROM courses c LEFT JOIN active_access a ON a.course_id=c.id
          LEFT JOIN course_results r ON r.course_id=c.id LEFT JOIN revenue v ON v.course_id=c.id
          WHERE c.status='published' OR r.completed>0 OR v.revenue IS NOT NULL
          ORDER BY "activeEnrollments" DESC,"completedAttempts" DESC,c.title,c.id LIMIT 10
        ), exam_types(type,position) AS (VALUES ('mock',1),('pyq',2),('live',3)),
        exam_stats AS (
          SELECT t.type,t.position,count(r.id)::int AS "completedAttempts",
            count(r.id) FILTER (WHERE r.status='submitted')::int AS submitted,
            count(r.id) FILTER (WHERE r.status='expired')::int AS expired,
            count(DISTINCT r.user_id)::int AS "uniqueStudents",
            round(avg(100.0*r.score/nullif(r.max_score,0)),1)::float8 AS "averagePercentage"
          FROM exam_types t LEFT JOIN results r ON r.type=t.type GROUP BY t.type,t.position
        ) SELECT ${jsonRows(sql`course_stats`,sql`r."activeEnrollments" DESC,r."completedAttempts" DESC,r.title,r."courseId"`)} AS courses,
          ${jsonRows(sql`exam_stats`,sql`r.position`)} AS exams
      `)).rows;
      return {...data,asOf,since,paymentEnvironment:environment,currency:'INR'};
    }
  };
}
