import {and,asc,desc,count,eq,ilike,inArray,sql} from "drizzle-orm";
import {db} from "../../config/database.js";
import {videoSections as sections,videoLectures as lectures,courseVideoSections as links,courses} from "../../db/schema.js";
const summary={
  id:sections.id,title:sections.title,description:sections.description,status:sections.status,
  createdAt:sections.createdAt,updatedAt:sections.updatedAt,
  lectureCount:sql`(SELECT count(*)::int FROM video_lectures WHERE section_id=video_sections.id)`.mapWith(Number),
  publishedCount:sql`(SELECT count(*)::int FROM video_lectures WHERE section_id=video_sections.id AND status='published')`.mapWith(Number),
  assignmentCount:sql`(SELECT count(*)::int FROM course_video_sections WHERE section_id=video_sections.id)`.mapWith(Number),
};
export async function listSections({page,limit,search,status}) {
  const where=and(search?ilike(sections.title,`%${search}%`):undefined,status?eq(sections.status,status):undefined);
  const [total]=await db.select({total:count()}).from(sections).where(where);
  const rows=await db.select(summary).from(sections).where(where).orderBy(desc(sections.createdAt),asc(sections.id)).limit(limit).offset((page-1)*limit);
  return {sections:rows,pagination:{page,limit,total:total.total,totalPages:Math.ceil(total.total/limit)}};
}
export async function sectionDetails(id,client=db){return (await client.select(summary).from(sections).where(eq(sections.id,id)))[0];}
export async function findSection(id,client=db,lock=false){const query=client.select().from(sections).where(eq(sections.id,id));return (await(lock?query.for("update"):query))[0];}
export async function createSection(input){return (await db.insert(sections).values(input).returning())[0];}
export async function updateSection(tx,id,input){await tx.update(sections).set({...input,updatedAt:new Date()}).where(eq(sections.id,id));return sectionDetails(id,tx);}
export const deleteSection=(tx,id)=>tx.delete(sections).where(eq(sections.id,id));
const lectureWhere=(sectionId,id)=>and(eq(lectures.sectionId,sectionId),eq(lectures.id,id));
export const listLectures=(sectionId,client=db)=>client.select().from(lectures).where(eq(lectures.sectionId,sectionId)).orderBy(asc(lectures.displayOrder));
export async function findLecture(sectionId,id,client=db){return (await client.select().from(lectures).where(lectureWhere(sectionId,id)))[0];}
export async function createLecture(tx,input){return (await tx.insert(lectures).values(input).returning())[0];}
export async function updateLecture(tx,sectionId,id,input){return (await tx.update(lectures).set({...input,updatedAt:new Date()}).where(lectureWhere(sectionId,id)).returning())[0];}
export const deleteLecture=(tx,sectionId,id)=>tx.delete(lectures).where(lectureWhere(sectionId,id));
export async function findCourse(id,client=db,lock=false){const query=client.select({id:courses.id,title:courses.title}).from(courses).where(eq(courses.id,id));return (await(lock?query.for("update"):query))[0];}
export const listAssignments=(courseId,client=db)=>client.select({...summary,sectionId:sections.id,assignmentId:links.id,displayOrder:links.displayOrder}).from(links).innerJoin(sections,eq(links.sectionId,sections.id)).where(eq(links.courseId,courseId)).orderBy(asc(links.displayOrder),asc(links.id));
export const lockSections=(tx,ids)=>tx.select().from(sections).where(inArray(sections.id,ids)).orderBy(asc(sections.id)).for("update");
export const addAssignments=(tx,entries)=>tx.insert(links).values(entries).onConflictDoNothing();
const linkWhere=(courseId,sectionId)=>and(eq(links.courseId,courseId),eq(links.sectionId,sectionId));
export async function editAssignment(tx,courseId,sectionId,input){return (await tx.update(links).set(input).where(linkWhere(courseId,sectionId)).returning())[0];}
export async function removeAssignment(tx,courseId,sectionId){return (await tx.delete(links).where(linkWhere(courseId,sectionId)).returning())[0];}
