import { sql } from "drizzle-orm";
import { db } from "../../../config/database.js";
import AppError from "../../../utils/AppError.js";
import { lockLearningEntitlement } from "../../learning/learning.repository.js";
import { assignedTest } from "../student/student-live.repository.js";

const conflict = message => new AppError(message, 409);
const missing = message => new AppError(message, 404);
const denied = () => new AppError("Active enrollment and the Live Tests module are required.", 403);
export const resultsPage = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });
const rows = async (tx, query) => (await tx.execute(query)).rows;

// Competition ranking: 1, 1, 3. Time taken is deliberately not a tie-breaker.
// Rows from deleted accounts remain in historical totals, but are not ranked.
const ranked = testId => sql`
  SELECT id, user_id, score,
    rank() OVER (ORDER BY score DESC)::int AS rank,
    row_number() OVER (ORDER BY score DESC, id)::int AS position
  FROM live_test_attempts
  WHERE live_test_id = ${testId} AND user_id IS NOT NULL
    AND status IN ('submitted', 'expired')
`;

export function createLiveResultsService(database = db, { clock = () => new Date() } = {}) {
  async function ready(tx, testId) {
    const [test] = await rows(tx, sql`
      SELECT id, title, status, ends_at AS "endsAt", (easy_count+medium_count+hard_count) AS "totalQuestions"
      FROM live_tests WHERE id = ${testId}
    `);
    if (!test) throw missing("Live test not found.");
    if (test.status !== "published" || new Date(test.endsAt) > clock()) {
      throw conflict("Results are available only after a published live test ends.");
    }
    const [pending] = await rows(tx, sql`
      SELECT count(*)::int AS total FROM live_test_attempts
      WHERE live_test_id = ${testId} AND status = 'in_progress'
    `);
    if (pending.total) throw conflict("Results are still being finalized. Please refresh shortly.");
    return { id: test.id, title: test.title, totalQuestions: test.totalQuestions };
  }

  const transaction = callback => database.transaction(callback, { isolationLevel: "repeatable read" });
  const attemptFields = sql`
    a.id AS "attemptId", a.user_id AS "userId", u.name, u.email,
    c.title AS "courseTitle", a.status, a.score, a.correct_count AS "correctCount",
    a.incorrect_count AS "incorrectCount", a.unanswered_count AS "unansweredCount",
    a.started_at AS "startedAt", a.completed_at AS "completedAt",
    extract(epoch FROM (a.completed_at-a.started_at))::int AS "elapsedSeconds", r.rank
  `;
  const attemptJoin = testId => sql`
    FROM live_test_attempts a
    LEFT JOIN users u ON u.id = a.user_id
    JOIN courses c ON c.id = a.course_id
    LEFT JOIN (${ranked(testId)}) r ON r.id = a.id
    WHERE a.live_test_id = ${testId} AND a.status IN ('submitted','expired')
  `;

  return {
    analytics: testId => transaction(async tx => {
      const test = await ready(tx, testId);
      const [summary] = await rows(tx, sql`
        SELECT count(*)::int AS participants,
          count(*) FILTER (WHERE status='submitted')::int AS submitted,
          count(*) FILTER (WHERE status='expired')::int AS expired,
          count(*) FILTER (WHERE user_id IS NULL)::int AS "deletedAccounts",
          round(avg(score), 2)::float8 AS "averageScore",
          min(score) AS "lowestScore", max(score) AS "highestScore"
        FROM live_test_attempts WHERE live_test_id = ${testId}
      `);
      const questions = await rows(tx, sql`
        SELECT q.id AS "questionId", q.position, q.question_text AS "questionText", q.difficulty,
          count(a.selected_option_id) FILTER (WHERE a.selected_option_id=q.correct_option_id)::int AS correct,
          count(a.selected_option_id) FILTER (WHERE a.selected_option_id<>q.correct_option_id)::int AS incorrect,
          (${summary.participants}::int-count(a.selected_option_id)::int) AS unanswered
        FROM live_test_questions q
        LEFT JOIN live_test_answers a ON a.question_id=q.id AND a.live_test_id=q.live_test_id
        WHERE q.live_test_id = ${testId}
        GROUP BY q.id ORDER BY q.position
      `);
      return { test, summary, questions };
    }),
    results: (testId, { page, limit }) => transaction(async tx => {
      const test = await ready(tx, testId);
      const [count] = await rows(tx, sql`SELECT count(*)::int AS total FROM live_test_attempts WHERE live_test_id=${testId}`);
      const results = await rows(tx, sql`SELECT ${attemptFields} ${attemptJoin(testId)}
        ORDER BY a.score DESC, a.id LIMIT ${limit} OFFSET ${(page-1)*limit}`);
      return { test, results, pagination: resultsPage(page, limit, count.total) };
    }),
    individual: (testId, attemptId) => transaction(async tx => {
      const test = await ready(tx, testId);
      const [attempt] = await rows(tx, sql`SELECT ${attemptFields} ${attemptJoin(testId)} AND a.id=${attemptId}`);
      if (!attempt) throw missing("Attempt not found in this live test.");
      const questions = await rows(tx, sql`
        SELECT q.id AS "questionId", q.position, q.question_text AS "questionText", q.difficulty,
          q.options, q.explanation, (q.object_key IS NOT NULL) AS "hasImage", q.correct_option_id AS "correctOptionId",
          a.selected_option_id AS "selectedOptionId", coalesce(a.marked_for_review,false) AS "markedForReview"
        FROM live_test_questions q
        LEFT JOIN live_test_answers a ON a.question_id=q.id AND a.live_test_id=q.live_test_id AND a.attempt_id=${attemptId}
        WHERE q.live_test_id=${testId} ORDER BY q.position
      `);
      return { test, attempt, questions: questions.map(q=>({...q,options:q.options.map(({id,text})=>({id,text}))})) };
    }),
    leaderboard: (userId, courseId, testId, { page, limit }) => transaction(async tx => {
      const access = await lockLearningEntitlement(tx, userId, courseId, clock, "live-tests");
      if (!access) throw denied();
      const assignment = await assignedTest(tx, courseId, testId);
      if (!assignment) throw missing("Live test not assigned to this course.");
      const test = await ready(tx, testId);
      const [own] = await rows(tx, sql`SELECT rank, score FROM (${ranked(testId)}) r WHERE user_id=${userId}`);
      if (!own) throw missing("Only students who took this test can view its leaderboard.");
      const [count] = await rows(tx, sql`SELECT count(*)::int AS total FROM (${ranked(testId)}) r`);
      // Never expose participant names, emails, UUIDs or course IDs to students.
      const entries = await rows(tx, sql`SELECT rank, position, score, (user_id=${userId}) AS "isYou"
        FROM (${ranked(testId)}) r ORDER BY position LIMIT ${limit} OFFSET ${(page-1)*limit}`);
      if (access.expiresAt && access.expiresAt <= clock()) throw denied();
      return { test, own, entries, pagination: resultsPage(page, limit, count.total) };
    }),
  };
}

export const liveResultsService = createLiveResultsService();
