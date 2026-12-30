import {masterclasses} from "../../db/schema.js";
import {and,asc,desc,count,eq,ilike,or,sql,gte,lte} from "drizzle-orm";
import {db} from "../../config/database.js";
import {enrollmentOrders as orders,courseEnrollments as enrollments,installments,payments,users,courses} from "../../db/schema.js";
const context={enrollment:enrollments,course:{id:sql`coalesce(${courses.id},${masterclasses.id})`,title:sql`coalesce(${courses.title},${masterclasses.title})`},student:{id:users.id,name:users.name,email:users.email}};
const common=client=>client.select({order:orders,...context}).from(orders).innerJoin(enrollments,eq(orders.enrollmentId,enrollments.id)).leftJoin(courses,eq(enrollments.courseId,courses.id)).leftJoin(masterclasses,eq(masterclasses.id,enrollments.masterclassId)).leftJoin(users,eq(enrollments.userId,users.id));
export async function findOrder(client,id,lock=false){
  const query=client.select().from(orders).where(eq(orders.id,id));
  return (await(lock?query.for("update"):query))[0];
}
export async function orderContext(client,id){return (await common(client).where(eq(orders.id,id)))[0];}
export const listPlan=(client,id)=>client.select().from(installments).where(eq(installments.orderId,id)).orderBy(asc(installments.installmentNumber));
export const listLedger=(client,id)=>client.select().from(payments).where(eq(payments.orderId,id)).orderBy(asc(payments.createdAt),asc(payments.id));
export async function findPayment(client,id){return (await client.select().from(payments).where(eq(payments.id,id)))[0];}
export async function addPayment(client,input){return (await client.insert(payments).values(input).returning())[0];}
export async function convertOrder(client,id){await client.update(orders).set({collectionMode:"installments",updatedAt:new Date()}).where(eq(orders.id,id));}
export async function changeDueDate(client,id,dueDate){await client.update(installments).set({dueDate,updatedAt:new Date()}).where(eq(installments.id,id));}
function commonWhere(query,environment){
  return and(eq(orders.environment,environment),query.courseId?eq(courses.id,query.courseId):undefined,
    query.orderId?eq(orders.id,query.orderId):undefined,
    query.userId?eq(enrollments.userId,query.userId):undefined,
    query.search?or(ilike(users.name,`%${query.search}%`),ilike(users.email,`%${query.search}%`),ilike(masterclasses.title,`%${query.search}%`),ilike(courses.title,`%${query.search}%`)):undefined);
}
const pagination=(query,total)=>({page:query.page,limit:query.limit,total,totalPages:Math.ceil(total/query.limit)});
export async function listInstallments(query,environment,today,client=db){
  const net=sql`coalesce((select sum(case when p.transaction_type='refund' then -p.amount_paise else p.amount_paise end) from payments p where p.installment_id=${installments.id} and p.status='succeeded'),0)`;
  const outstanding=sql`greatest(0,${installments.amountPaise}-${net})`;
  const state=sql`case when ${outstanding}=0 then 'paid' when ${installments.dueDate}<${today}::date then 'overdue' when ${net}>0 then 'partially_paid' else 'pending' end`;
  const where=and(commonWhere(query,environment),query.status?sql`${state}=${query.status}`:undefined,
    query.dueFrom?gte(installments.dueDate,query.dueFrom):undefined,query.dueTo?lte(installments.dueDate,query.dueTo):undefined);
  const base=fields=>client.select(fields).from(installments).innerJoin(orders,eq(installments.orderId,orders.id)).innerJoin(enrollments,eq(orders.enrollmentId,enrollments.id)).leftJoin(courses,eq(enrollments.courseId,courses.id)).leftJoin(masterclasses,eq(masterclasses.id,enrollments.masterclassId)).leftJoin(users,eq(enrollments.userId,users.id)).where(where);
  const [total]=await base({total:count()});
  const rows=await base({installment:installments,...context,paidPaise:net.mapWith(BigInt),outstandingPaise:outstanding.mapWith(BigInt),status:state})
    .orderBy(asc(installments.dueDate),asc(installments.id)).limit(query.limit).offset((query.page-1)*query.limit);
  return {installments:rows,pagination:pagination(query,total.total)};
}
export async function listPayments(query,environment,client=db){
  const where=and(commonWhere(query,environment),query.method?eq(payments.method,query.method):undefined,query.provider?eq(payments.provider,query.provider):undefined,query.status?eq(payments.status,query.status):undefined,query.transactionType?eq(payments.transactionType,query.transactionType):undefined);
  const base=fields=>client.select(fields).from(payments).innerJoin(orders,eq(payments.orderId,orders.id)).innerJoin(enrollments,eq(orders.enrollmentId,enrollments.id)).leftJoin(courses,eq(enrollments.courseId,courses.id)).leftJoin(masterclasses,eq(masterclasses.id,enrollments.masterclassId)).leftJoin(users,eq(enrollments.userId,users.id)).where(where);
  const [total]=await base({total:count()});
  const rows=await base({payment:payments,...context}).orderBy(desc(payments.createdAt),asc(payments.id)).limit(query.limit).offset((query.page-1)*query.limit);
  return {payments:rows,pagination:pagination(query,total.total)};
}
