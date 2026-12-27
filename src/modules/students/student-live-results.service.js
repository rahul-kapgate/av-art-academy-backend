import { sql } from "drizzle-orm";
import AppError from "../../utils/AppError.js";

const rows = async (tx, statement) => (await tx.execute(statement)).rows;

// Match the existing live-results.ready policy: a published test must have
// ended and every participant must be finalized before scores are available.
export function createStudentLiveResultsService(database, {clock = () => new Date()} = {}) {
  return async (userId, query) => database.transaction(async tx => {
    const [student] = await rows(tx, sql`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
      WHERE u.id=${userId} AND r.slug='user'`);
    if (!student) throw new AppError("Student not found.",404);
    const now = clock().toISOString();
    const conditions = [sql`a.user_id=${userId}`];
    if(query.courseId) conditions.push(sql`a.course_id=${query.courseId}`);
    if(query.status) conditions.push(sql`a.status=${query.status}`);
    if(query.from) conditions.push(sql`a.started_at >= (${query.from}::date::timestamp AT TIME ZONE 'Asia/Kolkata')`);
    if(query.to) conditions.push(sql`a.started_at < ((${query.to}::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata')`);
    const scope = sql`
      SELECT a.*, t.title AS test_title, c.title AS course_title,
        (t.status='published' AND t.ends_at<=${now}::timestamptz
          AND a.status IN ('submitted','expired') AND NOT EXISTS (
            SELECT 1 FROM live_test_attempts pending WHERE pending.live_test_id=t.id AND pending.status='in_progress'
          )) AS result_ready
      FROM live_test_attempts a JOIN live_tests t ON t.id=a.live_test_id
      JOIN courses c ON c.id=a.course_id WHERE ${sql.join(conditions,sql` AND `)}
    `;
    const [summary] = await rows(tx, sql`
      SELECT count(*)::int AS "totalAttempts",
        count(*) FILTER (WHERE status IN ('submitted','expired'))::int AS "completedAttempts",
        count(*) FILTER (WHERE status='in_progress')::int AS "inProgress",
        count(*) FILTER (WHERE result_ready)::int AS "availableResults",
        round(avg(100.0*score/nullif(total_questions,0)) FILTER (WHERE result_ready),2)::float8 AS "averagePercentage",
        round(min(100.0*score/nullif(total_questions,0)) FILTER (WHERE result_ready),2)::float8 AS "lowestPercentage",
        round(max(100.0*score/nullif(total_questions,0)) FILTER (WHERE result_ready),2)::float8 AS "highestPercentage",
        round(100.0*sum(correct_count) FILTER (WHERE result_ready)/
          nullif(sum(correct_count+incorrect_count) FILTER (WHERE result_ready),0),2)::float8 AS accuracy
      FROM (${scope}) scoped`);
    const attempts = await rows(tx, sql`
      SELECT id AS "attemptId",user_id AS "userId",course_id AS "courseId",course_title AS "courseTitle",
        live_test_id AS "liveTestId",test_title AS "testTitle",status,total_questions AS "totalQuestions",
        started_at AS "startedAt",deadline_at AS "deadlineAt",completed_at AS "completedAt",
        result_ready AS "resultReady",
        CASE WHEN result_ready THEN score END AS score,
        CASE WHEN result_ready THEN correct_count END AS "correctCount",
        CASE WHEN result_ready THEN incorrect_count END AS "incorrectCount",
        CASE WHEN result_ready THEN unanswered_count END AS "unansweredCount",
        CASE WHEN result_ready THEN round(100.0*score/nullif(total_questions,0),2)::float8 END AS "scorePercentage",
        CASE WHEN result_ready THEN round(100.0*correct_count/nullif(correct_count+incorrect_count,0),2)::float8 END AS accuracy,
        CASE WHEN result_ready THEN floor(extract(epoch FROM completed_at-started_at))::int END AS "elapsedSeconds"
      FROM (${scope}) scoped ORDER BY started_at DESC,id
      LIMIT ${query.limit} OFFSET ${(query.page-1)*query.limit}`);
    return {summary,attempts,pagination:{page:query.page,limit:query.limit,total:summary.totalAttempts,totalPages:Math.ceil(summary.totalAttempts/query.limit)}};
  }, {isolationLevel:"repeatable read",accessMode:"read only"});
}
