import { and, asc, count, desc, eq, lte, sql } from "drizzle-orm";
import { coursePyqPapers, pyqPapers, pyqQuestions,
  pyqTestAttempts as attempts, pyqTestAttemptQuestions as questions } from "../../../db/schema.js";
import { lockEntitlement as lockCourseEntitlement } from "../../mock-test/attempts/attempt.repository.js";

export const lockEntitlement = (tx,userId,courseId,clock) => lockCourseEntitlement(tx,userId,courseId,clock,"pyq-tests");

export function assignedPapers(tx,courseId) {
  return tx.select({
    id:pyqPapers.id,title:pyqPapers.title,year:pyqPapers.year,examDay:pyqPapers.examDay,
    totalQuestions:pyqPapers.totalQuestions,durationMinutes:pyqPapers.durationMinutes,
    displayOrder:coursePyqPapers.displayOrder,
    totalMarks:sql`(select coalesce(sum(marks),0)::int from pyq_questions where paper_id=pyq_papers.id)`.mapWith(Number),
  }).from(coursePyqPapers).innerJoin(pyqPapers,eq(coursePyqPapers.paperId,pyqPapers.id))
    .where(and(eq(coursePyqPapers.courseId,courseId),eq(pyqPapers.status,"published")))
    .orderBy(asc(coursePyqPapers.displayOrder),desc(pyqPapers.year),asc(pyqPapers.examDay),asc(pyqPapers.id));
}

export async function assignedPaper(tx,courseId,paperId) {
  const [paper]=await tx.select({id:pyqPapers.id,title:pyqPapers.title,year:pyqPapers.year,examDay:pyqPapers.examDay,totalQuestions:pyqPapers.totalQuestions,durationMinutes:pyqPapers.durationMinutes})
    .from(coursePyqPapers).innerJoin(pyqPapers,eq(coursePyqPapers.paperId,pyqPapers.id))
    .where(and(eq(coursePyqPapers.courseId,courseId),eq(coursePyqPapers.paperId,paperId),eq(pyqPapers.status,"published")))
    .for("share",{of:[coursePyqPapers,pyqPapers]});
  return paper ?? null;
}

export const paperQuestions=(tx,paperId)=>tx.select().from(pyqQuestions).where(eq(pyqQuestions.paperId,paperId)).orderBy(asc(pyqQuestions.displayOrder)).for("share");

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
