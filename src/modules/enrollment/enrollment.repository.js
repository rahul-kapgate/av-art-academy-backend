import {masterclasses} from "../../db/schema.js";
import { normalizeWhatsAppGroupLink } from "../course/shared/whatsapp-group.js";
import {and,asc,count,desc,eq,ilike,inArray,or,sql} from "drizzle-orm";
import {db} from "../../config/database.js";
import {courses,courseDetails,users,roles,courseEnrollments as enrollments,enrollmentOrders as orders,payments,installments} from "../../db/schema.js";

const courseSummary={id:sql`coalesce(${courses.id},${masterclasses.id})`,title:sql`coalesce(${courses.title},${masterclasses.title})`,slug:sql`coalesce(${courses.slug},${masterclasses.slug})`,status:sql`coalesce(${courses.status},${masterclasses.status})`,thumbnailUrl:sql`coalesce(${courses.thumbnailUrl},${masterclasses.thumbnailUrl})`,isFree:sql`coalesce(${courses.isFree},${masterclasses.isFree})`};
const studentSummary={id:users.id,name:users.name,email:users.email,accountStatus:users.accountStatus};
const fields={enrollment:enrollments,course:courseSummary,student:studentSummary};
const state=now=>sql`case when ${enrollments.userId} is null or ${enrollments.status}='revoked' then 'revoked'
  when ${enrollments.status}<>'active' or ${enrollments.startsAt} is null or ${enrollments.startsAt} > ${now.toISOString()}::timestamptz then 'pending'
  when ${enrollments.expiresAt} is not null and ${enrollments.expiresAt} <= ${now.toISOString()}::timestamptz then 'expired'
  else 'active' end`;
const base=client=>client.select(fields).from(enrollments).leftJoin(courses,eq(courses.id,enrollments.courseId)).leftJoin(masterclasses,eq(masterclasses.id,enrollments.masterclassId)).leftJoin(users,eq(users.id,enrollments.userId));
function conditions(query,now,ownerId) {
  return and(ownerId?sql`${enrollments.courseId} is not null`:undefined,ownerId?eq(enrollments.userId,ownerId):undefined,
    query.userId?eq(enrollments.userId,query.userId):undefined,
    query.courseId?eq(enrollments.courseId,query.courseId):undefined,
    query.source?eq(enrollments.source,query.source):undefined,
    query.status?sql`${state(now)}=${query.status}`:undefined,
    query.search?or(ilike(users.name,`%${query.search}%`),ilike(users.email,`%${query.search}%`),ilike(masterclasses.title,`%${query.search}%`),ilike(courses.title,`%${query.search}%`)):undefined);
}
export async function list(query,now,ownerId) {
  const where=conditions(query,now,ownerId);
  const [total]=await db.select({total:count()}).from(enrollments).leftJoin(courses,eq(courses.id,enrollments.courseId)).leftJoin(masterclasses,eq(masterclasses.id,enrollments.masterclassId)).leftJoin(users,eq(users.id,enrollments.userId)).where(where);
  const rows=await base(db).where(where).orderBy(desc(enrollments.enrolledAt),asc(enrollments.id)).limit(query.limit).offset((query.page-1)*query.limit);
  return {rows,pagination:{page:query.page,limit:query.limit,total:total.total,totalPages:Math.ceil(total.total/query.limit)}};
}
export async function details(client,id,ownerId){
  return (await base(client).where(and(eq(enrollments.id,id),ownerId?eq(enrollments.userId,ownerId):undefined)))[0];
}
export async function findByPair(client,userId,courseId,lock=false,mc=false){
  const query=client.select().from(enrollments).where(and(eq(enrollments.userId,userId),eq(mc?enrollments.masterclassId:enrollments.courseId,courseId)));
  return (await(lock?query.for("update"):query))[0];
}
export async function findById(client,id,lock=false){
  const query=client.select().from(enrollments).where(eq(enrollments.id,id));
  return (await(lock?query.for("update"):query))[0];
}
export async function lockStudent(client,id){
  const [row]=await client.select({id:users.id,name:users.name,email:users.email,accountStatus:users.accountStatus,role:roles.slug}).from(users).innerJoin(roles,eq(roles.id,users.roleId)).where(eq(users.id,id)).for("update",{of:users});
  return row;
}
export function asProduct(row){
  if(!row)return undefined;
  return {...row,masterclassId:row.id,visibility:"public",accessType:row.accessEndAt?"fixed_date":"lifetime"};
}
export async function lockCourse(client,id,mc=false){
  if(mc)return asProduct((await client.select().from(masterclasses).where(eq(masterclasses.id,id)).for("update"))[0]);
  return (await client.select().from(courses).where(eq(courses.id,id)).for("update"))[0];}
export async function createEnrollment(tx,input){return (await tx.insert(enrollments).values(input).returning())[0];}
export async function createOrder(tx,input){return (await tx.insert(orders).values(input).returning())[0];}
export async function updateEnrollment(tx,id,input){return (await tx.update(enrollments).set({...input,updatedAt:new Date()}).where(eq(enrollments.id,id)).returning())[0];}
export async function listOrders(client,ids){
  if(!ids.length)return [];
  return client.select().from(orders).where(inArray(orders.enrollmentId,ids)).orderBy(desc(orders.createdAt),asc(orders.id));
}
export async function listSettledPayments(client,ids){
  if(!ids.length)return [];
  return client.select({orderId:payments.orderId,installmentId:payments.installmentId,amountPaise:payments.amountPaise,status:payments.status,transactionType:payments.transactionType}).from(payments).where(and(inArray(payments.orderId,ids),eq(payments.status,"succeeded")));
}
export async function findStudents({page,limit,search}){
  const where=and(eq(roles.slug,"user"),eq(users.accountStatus,"active"),search?or(ilike(users.name,`%${search}%`),ilike(users.email,`%${search}%`)):undefined);
  const [total]=await db.select({total:count()}).from(users).innerJoin(roles,eq(roles.id,users.roleId)).where(where);
  const students=await db.select(studentSummary).from(users).innerJoin(roles,eq(roles.id,users.roleId)).where(where).orderBy(asc(users.name),asc(users.id)).limit(limit).offset((page-1)*limit);
  return {students,pagination:{page,limit,total:total.total,totalPages:Math.ceil(total.total/limit)}};
}

export async function listInstallments(client,ids){
  if(!ids.length)return [];
  return client.select().from(installments).where(inArray(installments.orderId,ids)).orderBy(asc(installments.installmentNumber));
}
export const createInstallments=(tx,rows)=>tx.insert(installments).values(rows).returning();


// Recheck entitlement in the same SQL statement that reads the private contact.
// Never expose a contact for another student's enrollment, expired/revoked
// access, unpublished courses, or a pending payment.
export async function getEnrolledCourseContact(client,userId,courseId,now=new Date()){
  const [row]=await client.select({whatsappContact:courseDetails.whatsappContact})
    .from(enrollments)
    .innerJoin(courses,eq(courses.id,enrollments.courseId))
    .innerJoin(courseDetails,eq(courseDetails.courseId,courses.id))
    .innerJoin(users,eq(users.id,enrollments.userId))
    .where(and(eq(enrollments.userId,userId),eq(enrollments.courseId,courseId),
      eq(courses.status,"published"),eq(users.accountStatus,"active"),
      sql`${state(now)}='active'`))
    .limit(1);
  // Legacy phone numbers are not group invites; never return them to students.
  return normalizeWhatsAppGroupLink(row?.whatsappContact);
}
