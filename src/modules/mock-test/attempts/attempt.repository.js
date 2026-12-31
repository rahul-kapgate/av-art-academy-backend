import { and, asc, count, desc, eq, lte, sql } from "drizzle-orm";
import {
  courseMockBanks, mockQuestionBanks, freeMockTests, users, courses,
  mockQuestions, mockTestAttempts as attempts, mockTestAttemptQuestions as questions,
} from "../../../db/schema.js";
import { lockLearningEntitlement } from "../../learning/learning.repository.js";

export const lockEntitlement = (tx,userId,courseId,clock,moduleSlug="mock-tests") =>
  lockLearningEntitlement(tx,userId,courseId,clock,moduleSlug);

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

const owner = (userId,scopeId,free=false) => and(eq(attempts.userId,userId),
  eq(attempts.attemptType,free?"free":"course"),
  free?eq(attempts.freeMockTestId,scopeId):eq(attempts.courseId,scopeId));

// A user row lock serializes trial starts across concurrent requests/instances.
export async function lockFreeAccess(tx,userId,testId) {
  const [user]=await tx.select({id:users.id}).from(users).where(and(eq(users.id,userId),eq(users.accountStatus,"active"))).for("update");
  if(!user)return null;
  const [test]=await tx.select().from(freeMockTests).where(eq(freeMockTests.id,testId)).for("share");
  return test ?? null;
}
export async function freeReady(tx,test) {
  const [course]=await tx.select({id:courses.id}).from(courses)
    .where(and(eq(courses.id,test.courseId),eq(courses.status,"published"),eq(courses.visibility,"public"))).for("share");
  if(!course || test.status!=="published")return false;
  const bank=await assignedBank(tx,test.courseId);
  return bank?.id===test.bankId;
}
export async function usedAttempts(tx,userId,testId) {
  const [row]=await tx.select({total:count()}).from(attempts).where(owner(userId,testId,true));
  return row.total;
}
export async function latestAttempt(tx,userId,testId) {
  const [row]=await tx.select().from(attempts).where(owner(userId,testId,true))
    .orderBy(desc(attempts.startedAt),asc(attempts.id)).limit(1);
  return row??null;
}
export async function activeAttempt(tx,userId,courseId,free=false) {
  const [row]=await tx.select().from(attempts).where(and(owner(userId,courseId,free),eq(attempts.status,"in_progress"))).for("update");
  return row ?? null;
}
export async function ownedAttempt(tx,userId,courseId,id,free=false) {
  const [row]=await tx.select().from(attempts).where(and(owner(userId,courseId,free),eq(attempts.id,id))).for("update");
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
export async function history(tx,userId,courseId,{page,limit},free=false) {
  const where=owner(userId,courseId,free);
  const [total]=await tx.select({total:count()}).from(attempts).where(where);
  const rows=await tx.select().from(attempts).where(where)
    .orderBy(desc(attempts.startedAt),asc(attempts.id)).limit(limit).offset((page-1)*limit);
  return {rows,pagination:{page,limit,total:total.total,totalPages:Math.ceil(total.total/limit)}};
}
export function overdueAttempts(tx,now,limit) {
  return tx.select().from(attempts).where(and(eq(attempts.status,"in_progress"),lte(attempts.deadlineAt,now)))
    .orderBy(asc(attempts.deadlineAt),asc(attempts.id)).limit(limit).for("update",{skipLocked:true});
}
