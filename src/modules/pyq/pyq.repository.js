import {and,asc,desc,count,eq,ilike,inArray,sql} from "drizzle-orm";
import {db} from "../../config/database.js";
import {pyqPapers as papers,pyqQuestions as questions,coursePyqPapers as links,courses} from "../../db/schema.js";
const summary={
  id:papers.id,title:papers.title,year:papers.year,examDay:papers.examDay,totalQuestions:papers.totalQuestions,
  durationMinutes:papers.durationMinutes,status:papers.status,createdAt:papers.createdAt,updatedAt:papers.updatedAt,
  questionCount:sql`(SELECT count(*)::int FROM pyq_questions WHERE paper_id=pyq_papers.id)`.mapWith(Number),
  totalMarks:sql`(SELECT coalesce(sum(marks),0)::int FROM pyq_questions WHERE paper_id=pyq_papers.id)`.mapWith(Number),
  assignmentCount:sql`(SELECT count(*)::int FROM course_pyq_papers WHERE paper_id=pyq_papers.id)`.mapWith(Number),
};
export async function listPapers({page,limit,search,year,status}) {
  const where=and(search?ilike(papers.title,`%${search}%`):undefined,year?eq(papers.year,year):undefined,status?eq(papers.status,status):undefined);
  const [total]=await db.select({total:count()}).from(papers).where(where);
  const rows=await db.select(summary).from(papers).where(where).orderBy(desc(papers.year),asc(papers.examDay),asc(papers.id)).limit(limit).offset((page-1)*limit);
  return {papers:rows,pagination:{page,limit,total:total.total,totalPages:Math.ceil(total.total/limit)}};
}
export async function paperDetails(id,client=db){return (await client.select(summary).from(papers).where(eq(papers.id,id)))[0];}
export async function findPaper(id,client=db,lock=false){const query=client.select().from(papers).where(eq(papers.id,id));return (await(lock?query.for("update"):query))[0];}
export async function createPaper(input){return (await db.insert(papers).values(input).returning())[0];}
export async function updatePaper(tx,id,input){await tx.update(papers).set({...input,updatedAt:new Date()}).where(eq(papers.id,id));return paperDetails(id,tx);}
export const deletePaper=(tx,id)=>tx.delete(papers).where(eq(papers.id,id));
const questionWhere=(paperId,id)=>and(eq(questions.paperId,paperId),eq(questions.id,id));
export const listQuestions=(paperId,client=db)=>client.select().from(questions).where(eq(questions.paperId,paperId)).orderBy(asc(questions.displayOrder));
export async function findQuestion(paperId,id,client=db){return (await client.select().from(questions).where(questionWhere(paperId,id)))[0];}
export async function createQuestion(tx,input){return (await tx.insert(questions).values(input).returning())[0];}
export async function updateQuestion(tx,paperId,id,input){return (await tx.update(questions).set({...input,updatedAt:new Date()}).where(questionWhere(paperId,id)).returning())[0];}
export const deleteQuestion=(tx,paperId,id)=>tx.delete(questions).where(questionWhere(paperId,id));
export async function findCourse(id,client=db,lock=false){const query=client.select({id:courses.id,title:courses.title}).from(courses).where(eq(courses.id,id));return (await(lock?query.for("update"):query))[0];}
export const listAssignments=(courseId,client=db)=>client.select({...summary,paperId:papers.id,assignmentId:links.id,displayOrder:links.displayOrder}).from(links).innerJoin(papers,eq(links.paperId,papers.id)).where(eq(links.courseId,courseId)).orderBy(asc(links.displayOrder),asc(links.id));
export const lockPapers=(tx,ids)=>tx.select().from(papers).where(inArray(papers.id,ids)).orderBy(asc(papers.id)).for("update");
export const addAssignments=(tx,entries)=>tx.insert(links).values(entries).onConflictDoNothing();
const linkWhere=(courseId,paperId)=>and(eq(links.courseId,courseId),eq(links.paperId,paperId));
export async function editAssignment(tx,courseId,paperId,input){return (await tx.update(links).set(input).where(linkWhere(courseId,paperId)).returning())[0];}
export async function removeAssignment(tx,courseId,paperId){return (await tx.delete(links).where(linkWhere(courseId,paperId)).returning())[0];}
