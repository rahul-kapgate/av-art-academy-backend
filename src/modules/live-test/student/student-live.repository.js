import { and, asc, count, desc, eq, inArray, lte } from "drizzle-orm";
import { liveTests as tests, courseLiveTests as links, liveTestQuestions as questions,
  liveTestAttempts as attempts, liveTestAnswers as answers } from "../../../db/schema.js";

const visible=(courseId)=>and(eq(links.courseId,courseId),inArray(tests.status,["published","cancelled"]));
export async function assignedTest(tx,courseId,testId){
  const [row]=await tx.select({test:tests}).from(links)
    .innerJoin(tests,eq(links.liveTestId,tests.id)).where(and(visible(courseId),eq(tests.id,testId)))
    .for("share",{of:[links,tests]});
  return row?.test??null;
}
export async function listTests(tx,userId,courseId,{page,limit}){
  const where=visible(courseId);
  const [n]=await tx.select({total:count()}).from(links).innerJoin(tests,eq(links.liveTestId,tests.id)).where(where);
  const rows=await tx.select({test:tests,attempt:attempts}).from(links).innerJoin(tests,eq(links.liveTestId,tests.id))
    .leftJoin(attempts,and(eq(attempts.liveTestId,tests.id),eq(attempts.userId,userId)))
    .where(where).orderBy(desc(tests.startsAt),asc(tests.id)).limit(limit).offset((page-1)*limit);
  return {rows,pagination:{page,limit,total:n.total,totalPages:Math.ceil(n.total/limit)}};
}
export async function ownedAttempt(tx,userId,testId){
  const [row]=await tx.select().from(attempts).where(and(eq(attempts.userId,userId),eq(attempts.liveTestId,testId))).for("update");
  return row??null;
}
export async function createAttempt(tx,input){
  const [row]=await tx.insert(attempts).values(input).onConflictDoNothing({target:[attempts.userId,attempts.liveTestId]}).returning();
  return row??null;
}
export async function paperCount(tx,testId){
  const [row]=await tx.select({total:count()}).from(questions).where(eq(questions.liveTestId,testId));return row.total;
}
function paperQuery(tx,attempt){
  return tx.select({question:questions,answer:answers}).from(questions)
    .leftJoin(answers,and(eq(answers.questionId,questions.id),eq(answers.liveTestId,questions.liveTestId),eq(answers.attemptId,attempt.id)));
}
export const paper=(tx,attempt)=>paperQuery(tx,attempt).where(eq(questions.liveTestId,attempt.liveTestId)).orderBy(asc(questions.position));
export async function question(tx,attempt,id){
  const [row]=await paperQuery(tx,attempt).where(and(eq(questions.liveTestId,attempt.liveTestId),eq(questions.id,id)));
  return row??null;
}
export async function saveAnswer(tx,attempt,qid,change){
  const [row]=await tx.insert(answers).values({attemptId:attempt.id,liveTestId:attempt.liveTestId,questionId:qid,...change})
    .onConflictDoUpdate({target:[answers.attemptId,answers.questionId],set:change}).returning();
  return row;
}
export async function updateAttempt(tx,id,change){
  const [row]=await tx.update(attempts).set(change).where(eq(attempts.id,id)).returning();return row;
}
export const overdue=(tx,now,limit)=>tx.select().from(attempts).where(and(eq(attempts.status,"in_progress"),lte(attempts.deadlineAt,now)))
  .orderBy(asc(attempts.deadlineAt),asc(attempts.id)).limit(limit).for("update",{skipLocked:true});
