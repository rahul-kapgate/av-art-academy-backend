import { and, asc, count, desc, eq, ilike, isNull, isNotNull, sql } from "drizzle-orm";
import { db } from "../../../config/database.js";
import { courses, mockQuestionBanks as banks, mockQuestions as questions, courseMockBanks as assignments, liveTests } from "../../../db/schema.js";

const bankSummary = {
  id:banks.id,name:banks.name,description:banks.description,status:banks.status,
  createdAt:banks.createdAt,updatedAt:banks.updatedAt,
  totalQuestions:sql`(SELECT count(*)::integer FROM "mock_questions" WHERE "mock_questions"."bank_id" = "mock_question_banks"."id")`.mapWith(Number),
  publishedQuestions:sql`(SELECT count(*)::integer FROM "mock_questions" WHERE "mock_questions"."bank_id" = "mock_question_banks"."id" AND status='published')`.mapWith(Number),
  easy:sql`(SELECT count(*)::integer FROM "mock_questions" WHERE "mock_questions"."bank_id" = "mock_question_banks"."id" AND status='published' AND difficulty='easy')`.mapWith(Number),
  medium:sql`(SELECT count(*)::integer FROM "mock_questions" WHERE "mock_questions"."bank_id" = "mock_question_banks"."id" AND status='published' AND difficulty='medium')`.mapWith(Number),
  hard:sql`(SELECT count(*)::integer FROM "mock_questions" WHERE "mock_questions"."bank_id" = "mock_question_banks"."id" AND status='published' AND difficulty='hard')`.mapWith(Number),
  assignmentCount:sql`(SELECT count(*)::integer FROM "course_mock_banks" WHERE "course_mock_banks"."bank_id" = "mock_question_banks"."id")`.mapWith(Number),
};
const questionSummary = {
  id:questions.id,bankId:questions.bankId,questionText:questions.questionText,options:questions.options,
  correctOptionId:questions.correctOptionId,difficulty:questions.difficulty,explanation:questions.explanation,
  status:questions.status,fileName:questions.fileName,fileSize:questions.fileSize,mimeType:questions.mimeType,
  hasImage:sql`${questions.objectKey} IS NOT NULL`.mapWith(Boolean),
  createdAt:questions.createdAt,updatedAt:questions.updatedAt,
};

export async function listBanks({page,limit,search,status},client=db) {
  const where=and(status?eq(banks.status,status):undefined,search?ilike(banks.name,`%${search}%`):undefined);
  const [total]=await client.select({total:count()}).from(banks).where(where);
  const rows=await client.select(bankSummary).from(banks).where(where)
    .orderBy(desc(banks.createdAt),asc(banks.id)).limit(limit).offset((page-1)*limit);
  return {banks:rows,pagination:{page,limit,total:total.total,totalPages:Math.ceil(total.total/limit)}};
}
export async function bankDetails(id,client=db) {
  const [row]=await client.select(bankSummary).from(banks).where(eq(banks.id,id));
  return row;
}
export async function findBank(id,client=db,lock=false) {
  const query=client.select().from(banks).where(eq(banks.id,id));
  const [row]=await (lock?query.for("update"):query);
  return row;
}
export async function createBank(input,client=db) {
  const [row]=await client.insert(banks).values(input).returning();return row;
}
export async function updateBank(id,input,tx) {
  await tx.update(banks).set({...input,updatedAt:new Date()}).where(eq(banks.id,id));
}
export async function bankInUse(tx,id) {
  const [q]=await tx.select({id:questions.id}).from(questions).where(eq(questions.bankId,id)).limit(1);
  const [a]=await tx.select({id:assignments.id}).from(assignments).where(eq(assignments.bankId,id)).limit(1);
  const [live]=await tx.select({id:liveTests.id}).from(liveTests).where(eq(liveTests.bankId,id)).limit(1);
  return Boolean(q||a||live);
}
export const deleteBank=(tx,id)=>tx.delete(banks).where(eq(banks.id,id));

export async function listQuestions(bankId,{page,limit,search,status,difficulty,images},client=db) {
  const where=and(eq(questions.bankId,bankId),status?eq(questions.status,status):undefined,
    difficulty?eq(questions.difficulty,difficulty):undefined,search?ilike(questions.questionText,`%${search}%`):undefined,
    images==="with"?isNotNull(questions.objectKey):images==="without"?isNull(questions.objectKey):undefined);
  const [total]=await client.select({total:count()}).from(questions).where(where);
  const rows=await client.select(questionSummary).from(questions).where(where)
    .orderBy(desc(questions.createdAt),asc(questions.id)).limit(limit).offset((page-1)*limit);
  return {questions:rows,pagination:{page,limit,total:total.total,totalPages:Math.ceil(total.total/limit)}};
}
const questionWhere=(bankId,id)=>and(eq(questions.bankId,bankId),eq(questions.id,id));
export async function findQuestion(bankId,id,client=db,lock=false) {
  const query=client.select().from(questions).where(questionWhere(bankId,id));
  const [row]=await (lock?query.for("update"):query);return row;
}
export async function createQuestion(tx,input) {
  const [row]=await tx.insert(questions).values(input).returning();return row;
}
export async function updateQuestion(tx,bankId,id,input) {
  const [row]=await tx.update(questions).set({...input,updatedAt:new Date()}).where(questionWhere(bankId,id)).returning();
  return row;
}
export const deleteQuestion=(tx,bankId,id)=>tx.delete(questions).where(questionWhere(bankId,id));

export async function findCourse(id,client=db,lock=false) {
  const query=client.select({id:courses.id,title:courses.title}).from(courses).where(eq(courses.id,id));
  const [row]=await (lock?query.for("update"):query);return row;
}
export async function courseBank(courseId,client=db) {
  const [row]=await client.select({id:assignments.id,bankId:banks.id,name:banks.name,status:banks.status})
    .from(assignments).innerJoin(banks,eq(assignments.bankId,banks.id)).where(eq(assignments.courseId,courseId));
  return row??null;
}
export async function assignBank(tx,courseId,bankId) {
  await tx.insert(assignments).values({courseId,bankId}).onConflictDoUpdate({
    target:assignments.courseId,set:{bankId,updatedAt:new Date()},
  });
  return courseBank(courseId,tx);
}
export const unassignBank=(tx,courseId)=>tx.delete(assignments).where(eq(assignments.courseId,courseId));
