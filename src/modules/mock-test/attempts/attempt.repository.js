import { and, asc, count, desc, eq, lte, sql } from "drizzle-orm";
import {
  courseEnrollments, courses, users, courseModules, modules, courseMockBanks, mockQuestionBanks,
  mockQuestions, mockTestAttempts as attempts, mockTestAttemptQuestions as questions,
} from "../../../db/schema.js";
import { activeAccess, activeCourseQuery } from "../../learning/learning.repository.js";

// Lock in enrollment-writer order (user -> course -> enrollment), then the
// module mapping. The enrollment row serializes starts and answer writes for
// this student/course, while other students can take the test concurrently.
export async function lockEntitlement(tx, userId, courseId, clock, moduleSlug = "mock-tests") {
  await tx.select({id:users.id}).from(users).where(eq(users.id,userId)).for("share");
  await tx.select({id:courses.id}).from(courses).where(eq(courses.id,courseId)).for("share");
  const [enrollment] = await activeCourseQuery(tx, {id:courseEnrollments.id, expiresAt:courseEnrollments.expiresAt})
    .where(and(activeAccess(userId,clock()),eq(courses.id,courseId))).for("update",{of:courseEnrollments});
  if (!enrollment) return null;
  const [module] = await tx.select({id:courseModules.id}).from(courseModules)
    .innerJoin(modules,eq(modules.id,courseModules.moduleId))
    .where(and(eq(courseModules.courseId,courseId),eq(courseModules.isEnabled,true),eq(modules.slug,moduleSlug)))
    .for("share",{of:courseModules});
  return module ? enrollment : null;
}

export async function assignedBank(tx, courseId) {
  const [row] = await tx.select({id:mockQuestionBanks.id}).from(courseMockBanks)
    .innerJoin(mockQuestionBanks,eq(mockQuestionBanks.id,courseMockBanks.bankId))
    .where(and(eq(courseMockBanks.courseId,courseId),eq(mockQuestionBanks.status,"active")))
    .for("share",{of:[courseMockBanks,mockQuestionBanks]});
  return row ?? null;
}

export function difficultyCounts(tx, bankId) {
  return tx.select({difficulty:mockQuestions.difficulty,count:count()}).from(mockQuestions)
    .where(and(eq(mockQuestions.bankId,bankId),eq(mockQuestions.status,"published")))
    .groupBy(mockQuestions.difficulty);
}

export function sampleQuestions(tx, bankId, difficulty, limit) {
  return tx.select().from(mockQuestions)
    .where(and(eq(mockQuestions.bankId,bankId),eq(mockQuestions.status,"published"),eq(mockQuestions.difficulty,difficulty)))
    .orderBy(sql`random()`).limit(limit).for("share");
}

const owner = (userId,courseId) => and(eq(attempts.userId,userId),eq(attempts.courseId,courseId));
export async function activeAttempt(tx,userId,courseId) {
  const [row]=await tx.select().from(attempts).where(and(owner(userId,courseId),eq(attempts.status,"in_progress"))).for("update");
  return row ?? null;
}
export async function ownedAttempt(tx,userId,courseId,id) {
  const [row]=await tx.select().from(attempts).where(and(owner(userId,courseId),eq(attempts.id,id))).for("update");
  return row ?? null;
}
export async function createAttempt(tx,input,snapshots) {
  const [row]=await tx.insert(attempts).values(input).returning();
  await tx.insert(questions).values(snapshots.map(q=>({...q,attemptId:row.id})));
  return row;
}
export const attemptQuestions=(tx,id)=>tx.select().from(questions).where(eq(questions.attemptId,id)).orderBy(asc(questions.position));
export async function attemptQuestion(tx,id,questionId) {
  const [row]=await tx.select().from(questions).where(and(eq(questions.attemptId,id),eq(questions.id,questionId)));
  return row ?? null;
}
export async function updateQuestion(tx,id,questionId,input) {
  const [row]=await tx.update(questions).set(input)
    .where(and(eq(questions.attemptId,id),eq(questions.id,questionId))).returning();
  return row;
}
export async function updateAttempt(tx,id,input) {
  const [row]=await tx.update(attempts).set(input).where(eq(attempts.id,id)).returning();
  return row;
}
export async function history(tx,userId,courseId,{page,limit}) {
  const where=owner(userId,courseId);
  const [total]=await tx.select({total:count()}).from(attempts).where(where);
  const rows=await tx.select().from(attempts).where(where)
    .orderBy(desc(attempts.startedAt),asc(attempts.id)).limit(limit).offset((page-1)*limit);
  return {rows,pagination:{page,limit,total:total.total,totalPages:Math.ceil(total.total/limit)}};
}
export function overdueAttempts(tx,now,limit) {
  return tx.select().from(attempts).where(and(eq(attempts.status,"in_progress"),lte(attempts.deadlineAt,now)))
    .orderBy(asc(attempts.deadlineAt),asc(attempts.id)).limit(limit).for("update",{skipLocked:true});
}
