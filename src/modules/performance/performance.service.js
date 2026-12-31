import { sql } from "drizzle-orm";

const TREND_LIMIT = 20;
const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" };
const rows = async (tx, statement) => (await tx.execute(statement)).rows;
const finished = sql`a.status IN ('submitted','expired')`;
const iso = row => ({ ...row, completedAt: new Date(row.completedAt).toISOString() });

export function createPerformanceService(database, { clock = () => new Date() } = {}) {
  // Same release rule as the student live result API: never reveal a score
  // before the shared test ends, or for a cancelled test.
  const released = now => sql`${finished} AND t.status='published' AND t.ends_at<=${now}::timestamptz`;

  // One row per finished attempt. Percentages use total marks, so PYQ papers with
  // weighted questions compare fairly with one-mark mock and live tests.
  const results = (userId, now, { courseId, type = "all" }) => {
    const course = courseId ? sql`AND a.course_id=${courseId}` : sql``;
    const parts = {
      mock: sql`SELECT 'mock' AS type, a.id, a.course_id, 'Mock Test'::text AS title, NULL::int AS paper_year, NULL::int AS exam_day,
        a.completed_at, a.score, a.total_questions AS max_score, a.total_questions, a.correct_count, a.incorrect_count, a.unanswered_count
        FROM mock_test_attempts a WHERE a.attempt_type='course' AND a.user_id=${userId} AND ${finished} ${course}`,
      pyq: sql`SELECT 'pyq', a.id, a.course_id, a.paper_title::text, a.paper_year, a.exam_day,
        a.completed_at, a.score, a.total_marks, a.total_questions, a.correct_count, a.incorrect_count, a.unanswered_count
        FROM pyq_test_attempts a WHERE a.user_id=${userId} AND ${finished} ${course}`,
      live: sql`SELECT 'live', a.id, a.course_id, t.title::text, NULL::int, NULL::int,
        a.completed_at, a.score, a.total_questions, a.total_questions, a.correct_count, a.incorrect_count, a.unanswered_count
        FROM live_test_attempts a JOIN live_tests t ON t.id=a.live_test_id
        WHERE a.user_id=${userId} AND ${released(now)} ${course}`,
    };
    // Column names come from the first SELECT, so name them explicitly.
    const selected = type === "all" ? [parts.mock, parts.pyq, parts.live] : [parts[type]];
    return sql`results(type,id,course_id,title,paper_year,exam_day,completed_at,score,max_score,total_questions,correct,incorrect,unanswered)
      AS (${sql.join(selected, sql` UNION ALL `)})`;
  };
  const stats = sql`count(*)::int AS completed,
    round(avg(100.0*score/max_score),1)::float8 AS "averagePercentage",
    round(max(100.0*score/max_score),1)::float8 AS "bestPercentage",
    round(100.0*sum(correct)/nullif(sum(correct+incorrect),0),1)::float8 AS accuracy`;
  const testFields = sql`r.id, r.type, r.title, r.paper_year AS "paperYear", r.exam_day AS "examDay",
    r.completed_at AS "completedAt", r.score, r.max_score AS "maxScore", r.total_questions AS "totalQuestions",
    r.correct AS "correctCount", r.incorrect AS "incorrectCount", r.unanswered AS "unansweredCount",
    round(100.0*r.score/r.max_score,1)::float8 AS "scorePercentage",
    round(100.0*r.correct/nullif(r.correct+r.incorrect,0),1)::float8 AS accuracy`;

  // Answers by difficulty, from the frozen questions the student actually saw.
  const answers = {
    mock: sql`SELECT q.difficulty, q.selected_option_id, q.correct_option_id
      FROM results r JOIN mock_test_attempt_questions q ON q.attempt_id=r.id WHERE r.type='mock'`,
    pyq: sql`SELECT q.difficulty, q.selected_option_id, q.correct_option_id
      FROM results r JOIN pyq_test_attempt_questions q ON q.attempt_id=r.id WHERE r.type='pyq'`,
    live: sql`SELECT q.difficulty, s.selected_option_id, q.correct_option_id
      FROM results r JOIN live_test_attempts a ON a.id=r.id JOIN live_test_questions q ON q.live_test_id=a.live_test_id
      LEFT JOIN live_test_answers s ON s.attempt_id=a.id AND s.question_id=q.id WHERE r.type='live'`,
  };

  return {
    async overview(userId, query) {
      const now = clock().toISOString();
      return database.transaction(async tx => {
        const scoped = sql`WITH ${results(userId, now, query)}`;
        const [summary] = await rows(tx, sql`${scoped} SELECT ${stats} FROM results`);
        const byType = await rows(tx, sql`WITH ${results(userId, now, { courseId: query.courseId })}
          SELECT type, ${stats} FROM results GROUP BY type`);
        const trend = await rows(tx, sql`${scoped} SELECT ${testFields} FROM results r
          ORDER BY r.completed_at DESC, r.id LIMIT ${TREND_LIMIT}`);
        const difficulty = await rows(tx, sql`${scoped} SELECT difficulty, count(*)::int AS total,
          count(*) FILTER (WHERE selected=answer)::int AS correct,
          round(100.0*count(*) FILTER (WHERE selected=answer)/count(*),1)::float8 AS "correctRate"
          FROM (${query.type === "all" ? sql.join(Object.values(answers), sql` UNION ALL `) : answers[query.type]}) q(difficulty,selected,answer)
          GROUP BY difficulty ORDER BY CASE difficulty WHEN 'easy' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END`);
        const courses = await rows(tx, sql`WITH ${results(userId, now, {})}
          SELECT c.id, c.title FROM courses c WHERE c.id IN (SELECT course_id FROM results) ORDER BY lower(c.title), c.id`);
        const [{ pending }] = await rows(tx, sql`SELECT count(*)::int AS pending FROM live_test_attempts a
          JOIN live_tests t ON t.id=a.live_test_id WHERE a.user_id=${userId} AND ${finished}
          AND t.status='published' AND t.ends_at>${now}::timestamptz
          ${query.courseId ? sql`AND a.course_id=${query.courseId}` : sql``}`);
        const empty = { completed: 0, averagePercentage: null, bestPercentage: null, accuracy: null };
        return {
          summary, difficulty, courses, liveResultsPending: pending,
          byType: ["mock", "pyq", "live"].map(type => byType.find(row => row.type === type) ?? { type, ...empty }),
          trend: trend.reverse().map(iso),
        };
      }, snapshot);
    },
    async tests(userId, { page, limit, ...query }) {
      const now = clock().toISOString();
      return database.transaction(async tx => {
        const scoped = sql`WITH ${results(userId, now, query)}`;
        const [{ total }] = await rows(tx, sql`${scoped} SELECT count(*)::int AS total FROM results`);
        // canOpen only controls a link; the course page still checks access itself.
        const list = await rows(tx, sql`${scoped} SELECT ${testFields},
          json_build_object('id',c.id,'title',c.title,'slug',c.slug) AS course,
          EXISTS (SELECT 1 FROM course_enrollments e JOIN course_modules cm ON cm.course_id=e.course_id AND cm.is_enabled
            JOIN modules m ON m.id=cm.module_id WHERE e.course_id=c.id AND e.user_id=${userId} AND e.status='active'
            AND e.starts_at<=${now}::timestamptz AND (e.expires_at IS NULL OR e.expires_at>${now}::timestamptz)
            AND c.status='published' AND m.slug=r.type||'-tests') AS "canOpen"
          FROM results r JOIN courses c ON c.id=r.course_id
          ORDER BY r.completed_at DESC, r.id LIMIT ${limit} OFFSET ${(page - 1) * limit}`);
        return { tests: list.map(iso), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
      }, snapshot);
    },
  };
}
