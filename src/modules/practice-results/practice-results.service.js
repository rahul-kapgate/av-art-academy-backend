import { sql } from "drizzle-orm";
import { db } from "../../config/database.js";
import AppError from "../../utils/AppError.js";
import { getSignedUrl } from "../../services/storage/storage.service.js";

// Admin reports read immutable attempt snapshots. They do not modify scores,
// finalize attempts, or consult the current version of a question for grading.
const rows = async (tx, query) => (await tx.execute(query)).rows;
const finished = sql`a.status IN ('submitted','expired')`;
const mockJoins = sql`
  FROM mock_test_attempts a
  LEFT JOIN users u ON u.id=a.user_id
  JOIN courses c ON c.id=a.course_id
  LEFT JOIN mock_question_banks b ON b.id=a.bank_id
`;
const pyqJoins = sql`
  FROM pyq_test_attempts a
  LEFT JOIN users u ON u.id=a.user_id
  JOIN courses c ON c.id=a.course_id
`;
function filters(query,pyq) {
  const clauses = [sql`true`];
  if (query.search) clauses.push(sql`(strpos(lower(u.name),lower(${query.search}))>0 OR strpos(lower(u.email),lower(${query.search}))>0)`);
  if (query.userId) clauses.push(sql`a.user_id=${query.userId}`);
  if (query.courseId) clauses.push(sql`a.course_id=${query.courseId}`);
  if (pyq) {
    if(query.paperId) clauses.push(sql`a.paper_id=${query.paperId}`);
    if(query.year!==undefined) clauses.push(sql`a.paper_year=${query.year}`);
    if(query.examDay==="none") clauses.push(sql`a.exam_day IS NULL`);
    else if(query.examDay!==undefined) clauses.push(sql`a.exam_day=${query.examDay}`);
  } else {
    if(query.bankId) clauses.push(sql`a.bank_id=${query.bankId}`);
    if(query.attemptType) clauses.push(sql`a.attempt_type=${query.attemptType}`);
  }
  if (query.status) clauses.push(sql`a.status=${query.status}`);
  // Date filters refer to the attempt's start date, inclusive in IST.
  if (query.from) clauses.push(sql`a.started_at >= (${query.from}::date::timestamp AT TIME ZONE 'Asia/Kolkata')`);
  if (query.to) clauses.push(sql`a.started_at < ((${query.to}::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata')`);
  return sql.join(clauses, sql` AND `);
}
const pagination = ({page,limit},total) => ({page,limit,total,totalPages:Math.ceil(total/limit)});
const attemptFieldsFor = (pyq,maxMarks) => sql`
  a.id AS "attemptId", a.user_id AS "userId", u.name, u.email,
  a.course_id AS "courseId", c.title AS "courseTitle",
  ${pyq ? sql`a.paper_id AS "paperId", a.paper_title AS "paperTitle", a.paper_year AS "paperYear", a.exam_day AS "examDay", a.total_marks AS "totalMarks"`
    : sql`a.bank_id AS "bankId", b.name AS "bankName", a.attempt_type AS "attemptType", a.free_mock_test_id AS "freeMockTestId"`},
  a.status, a.total_questions AS "totalQuestions", a.duration_minutes AS "durationMinutes",
  a.started_at AS "startedAt", a.deadline_at AS "deadlineAt", a.completed_at AS "completedAt",
  a.score, a.correct_count AS "correctCount", a.incorrect_count AS "incorrectCount",
  a.unanswered_count AS "unansweredCount",
  floor(extract(epoch FROM (a.completed_at-a.started_at)))::int AS "elapsedSeconds",
  round(100.0*a.score/nullif(${maxMarks},0),2)::float8 AS "scorePercentage",
  round(100.0*a.correct_count/nullif(a.correct_count+a.incorrect_count,0),2)::float8 AS accuracy
`;
const counts = sql`
  count(*)::int AS appearances,
  count(*) FILTER (WHERE q.selected_option_id=q.correct_option_id)::int AS correct,
  count(*) FILTER (WHERE q.selected_option_id<>q.correct_option_id)::int AS incorrect,
  count(*) FILTER (WHERE q.selected_option_id IS NULL)::int AS unanswered
`;
const percentages = sql`
  round(100.0*count(*) FILTER (WHERE q.selected_option_id=q.correct_option_id)/nullif(count(*),0),2)::float8 AS "correctRate",
  round(100.0*count(*) FILTER (WHERE q.selected_option_id=q.correct_option_id)/nullif(count(q.selected_option_id),0),2)::float8 AS accuracy
`;
function requireComplete(attempt) {
  if (!attempt) throw new AppError("Practice test attempt not found.",404);
  if (attempt.status==="in_progress") throw new AppError("Answers can be reviewed once the attempt is finalized.",409);
}

// Only internal, static SQL fragments select the report source. No table or
// column identifier is accepted from an HTTP request.
export function createPracticeResultsService(database=db,{sign=getSignedUrl,kind="mock"}={}) {
  if(kind!=="mock"&&kind!=="pyq")throw new Error("Invalid practice results kind.");
  const pyq=kind==="pyq";
  const joins=pyq?pyqJoins:mockJoins;
  const attemptTable=pyq?sql`pyq_test_attempts`:sql`mock_test_attempts`;
  const questionTable=pyq?sql`pyq_test_attempt_questions`:sql`mock_test_attempt_questions`;
  const maxMarks=pyq?sql`a.total_marks`:sql`a.total_questions`;
  const attemptFields=attemptFieldsFor(pyq,maxMarks);
  const questionMeta=pyq?sql`a.paper_title AS "paperTitle", a.paper_year AS "paperYear", a.exam_day AS "examDay", q.position,q.marks`
    :sql`b.name AS "bankName"`;
  const questionGroup=pyq?sql`a.paper_id,a.paper_title,a.paper_year,a.exam_day,q.position,q.marks`
    :sql`a.bank_id,b.name`;
  const transaction = callback => database.transaction(callback,{isolationLevel:"repeatable read"});
  return {
    analytics: query => transaction(async tx => {
      const where=filters(query,pyq);
      const [summary]=await rows(tx,sql`
        SELECT count(*)::int AS "totalAttempts", count(DISTINCT a.user_id)::int AS "uniqueStudents",
          count(*) FILTER (WHERE a.user_id IS NULL)::int AS "anonymousAttempts",
          count(*) FILTER (WHERE a.status='submitted')::int AS submitted,
          count(*) FILTER (WHERE a.status='expired')::int AS expired,
          count(*) FILTER (WHERE a.status='in_progress')::int AS "inProgress",
          count(*) FILTER (WHERE ${finished})::int AS "completedAttempts",
          round(avg(a.score),2)::float8 AS "averageScore", min(a.score) AS "lowestScore", max(a.score) AS "highestScore",
          round(avg(100.0*a.score/nullif(${maxMarks},0)),2)::float8 AS "averagePercentage",
          round(min(100.0*a.score/nullif(${maxMarks},0)),2)::float8 AS "lowestPercentage",
          round(max(100.0*a.score/nullif(${maxMarks},0)),2)::float8 AS "highestPercentage",
          round(100.0*sum(a.correct_count)/nullif(sum(a.correct_count+a.incorrect_count),0),2)::float8 AS accuracy
        ${joins} WHERE ${where}
      `);
      const difficulty=await rows(tx,sql`
        SELECT q.difficulty, ${counts}, ${percentages}
        ${joins} JOIN ${questionTable} q ON q.attempt_id=a.id
        WHERE ${where} AND ${finished}
        GROUP BY q.difficulty
        ORDER BY CASE q.difficulty WHEN 'easy' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END
      `);
      return {summary,difficulty};
    }),
    list: query => transaction(async tx => {
      const where=filters(query,pyq);
      const [count]=await rows(tx,sql`SELECT count(*)::int AS total ${joins} WHERE ${where}`);
      const attempts=await rows(tx,sql`SELECT ${attemptFields} ${joins} WHERE ${where}
        ORDER BY a.started_at DESC,a.id LIMIT ${query.limit} OFFSET ${(query.page-1)*query.limit}`);
      return {attempts,pagination:pagination(query,count.total)};
    }),
    questions: query => transaction(async tx => {
      // Group only the same source and snapshot version. If an admin changes
      // options, text, image or answer key, the old and new results stay distinct.
      // Deleted source IDs fall back to identical snapshots within the same bank.
      const grouped=sql`
        SELECT min(q.id::text) AS id, q.source_question_id AS "sourceQuestionId",
          ${questionMeta}, q.question_text AS "questionText", q.difficulty,
          ${counts}, ${percentages}
        ${joins} JOIN ${questionTable} q ON q.attempt_id=a.id
        WHERE ${filters(query,pyq)} AND ${finished}
        GROUP BY ${questionGroup},q.source_question_id,q.question_text,q.options,
          q.correct_option_id,q.difficulty,q.storage_provider,q.storage_bucket,q.object_key
      `;
      const [count]=await rows(tx,sql`SELECT count(*)::int AS total FROM (${grouped}) groups`);
      const questions=await rows(tx,sql`SELECT * FROM (${grouped}) groups ORDER BY appearances DESC,id
        LIMIT ${query.limit} OFFSET ${(query.page-1)*query.limit}`);
      return {questions,pagination:pagination(query,count.total)};
    }),
    detail: attemptId => transaction(async tx => {
      const [attempt]=await rows(tx,sql`SELECT ${attemptFields} ${joins} WHERE a.id=${attemptId}`);
      requireComplete(attempt);
      const questions=await rows(tx,sql`
        SELECT id,position,question_text AS "questionText",options,difficulty,explanation,
          ${pyq?sql`marks,`:sql``}
          correct_option_id AS "correctOptionId",selected_option_id AS "selectedOptionId",
          marked_for_review AS "markedForReview", (object_key IS NOT NULL) AS "hasImage"
        FROM ${questionTable} WHERE attempt_id=${attemptId} ORDER BY position
      `);
      return {attempt,questions:questions.map(q=>({...q,options:q.options.map(({id,text})=>({id,text}))}))};
    }),
    image: async (attemptId,questionId) => {
      const object=await transaction(async tx => {
        const [attempt]=await rows(tx,sql`SELECT status FROM ${attemptTable} WHERE id=${attemptId}`);
        requireComplete(attempt);
        const [image]=await rows(tx,sql`SELECT storage_provider AS "storageProvider",storage_bucket AS "storageBucket",object_key AS "objectKey"
          FROM ${questionTable} WHERE attempt_id=${attemptId} AND id=${questionId} AND object_key IS NOT NULL`);
        if (!image) throw new AppError("Question image not found.",404);
        return image;
      });
      return {url:await sign(object),expiresIn:300};
    },
  };
}
