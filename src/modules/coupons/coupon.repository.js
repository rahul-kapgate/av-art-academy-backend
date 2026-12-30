import {masterclasses} from "../../db/schema.js";
import {and,asc,count,desc,eq,inArray,or,ilike,sql} from "drizzle-orm";
import {db} from "../../config/database.js";
import {coupons,couponCourses,couponRedemptions as redemptions,enrollmentOrders as orders,courseEnrollments as enrollments,courses,users} from "../../db/schema.js";

export async function findCoupon(client,field,value,lock=false){
  const query=client.select().from(coupons).where(eq(coupons[field],value));
  return (await(lock?query.for("update"):query))[0];
}
export const getCourseIds=async(client,id)=>(await client.select({id:couponCourses.courseId}).from(couponCourses).where(eq(couponCourses.couponId,id)).orderBy(asc(couponCourses.courseId))).map(row=>row.id);
// Acquire course locks before the coupon lock, consistent with enrollment.
export async function lockCourses(tx,ids){
  if(!ids.length)return [];
  return tx.select({id:sql`coalesce(${courses.id},${masterclasses.id})`}).from(courses).where(inArray(courses.id,ids)).orderBy(asc(courses.id)).for("key share");
}
export async function insertCoupon(tx,values){return (await tx.insert(coupons).values(values).returning())[0];}
export async function updateCoupon(tx,id,values){return (await tx.update(coupons).set({...values,updatedAt:new Date()}).where(eq(coupons.id,id)).returning())[0];}
export async function replaceCourses(tx,id,ids){
  await tx.delete(couponCourses).where(eq(couponCourses.couponId,id));
  if(ids.length)await tx.insert(couponCourses).values(ids.map(courseId=>({couponId:id,courseId})));
}
const validReservation=now=>sql`(${redemptions.status}='reserved' AND ${redemptions.reservedUntil}>${now.toISOString()}::timestamptz)`;
const used=now=>or(eq(redemptions.status,"redeemed"),validReservation(now));
export async function usage(client,id,environment,now,userId){
  const [row]=await client.select({
    redeemed:sql`count(*) filter (where ${redemptions.status}='redeemed')`.mapWith(Number),
    reserved:sql`count(*) filter (where ${validReservation(now)})`.mapWith(Number),
    userUsed:sql`count(*) filter (where ${used(now)} AND ${userId?eq(enrollments.userId,userId):sql`false`})`.mapWith(Number),
  }).from(redemptions).innerJoin(orders,eq(orders.id,redemptions.orderId)).innerJoin(enrollments,eq(enrollments.id,orders.enrollmentId))
    .where(and(eq(redemptions.couponId,id),eq(orders.environment,environment)));
  return {...row,used:row.redeemed+row.reserved};
}
// Batch list-page associations and balances instead of N+1 database queries.
export async function listMetadata(client,ids,environment,now){
  if(!ids.length)return {coursesByCoupon:new Map(),usageByCoupon:new Map()};
  const mappings=await client.select({couponId:couponCourses.couponId,courseId:couponCourses.courseId}).from(couponCourses)
    .where(inArray(couponCourses.couponId,ids)).orderBy(asc(couponCourses.courseId));
  const rows=await client.select({couponId:redemptions.couponId,
    redeemed:sql`count(*) filter (where ${redemptions.status}='redeemed')`.mapWith(Number),
    reserved:sql`count(*) filter (where ${validReservation(now)})`.mapWith(Number),
  }).from(redemptions).innerJoin(orders,eq(orders.id,redemptions.orderId))
    .where(and(inArray(redemptions.couponId,ids),eq(orders.environment,environment))).groupBy(redemptions.couponId);
  const coursesByCoupon=new Map();
  for(const row of mappings){
    if(!coursesByCoupon.has(row.couponId))coursesByCoupon.set(row.couponId,[]);
    coursesByCoupon.get(row.couponId).push(row.courseId);
  }
  const usageByCoupon=new Map(rows.map(row=>[row.couponId,{redeemed:row.redeemed,reserved:row.reserved,used:row.redeemed+row.reserved}]));
  return {coursesByCoupon,usageByCoupon};
}
// Caller holds the coupon row lock and has checked eligibility in this transaction.
export async function redeemConfirmed(tx,couponId,orderId,now){
  await tx.insert(redemptions).values({couponId,orderId,status:"redeemed",createdAt:now,reservedUntil:new Date(now.getTime()+15*60*1000),redeemedAt:now});
}
const state=now=>sql`case when not ${coupons.isActive} then 'inactive' when ${coupons.validFrom}>${now.toISOString()}::timestamptz then 'scheduled' when ${coupons.validUntil} is not null and ${coupons.validUntil}<=${now.toISOString()}::timestamptz then 'expired' else 'active' end`;
const pagination=(q,total)=>({page:q.page,limit:q.limit,total,totalPages:Math.ceil(total/q.limit)});
export async function listCoupons(query,now){
  const where=and(query.search?or(ilike(coupons.code,`%${query.search}%`),ilike(coupons.description,`%${query.search}%`)):undefined,
    query.status?sql`${state(now)}=${query.status}`:undefined,
    query.courseId?or(eq(coupons.scope,"all_courses"),sql`exists (select 1 from coupon_courses cc where cc.coupon_id=${coupons.id} and cc.course_id=${query.courseId}::uuid)`):undefined);
  const [total]=await db.select({total:count()}).from(coupons).where(where);
  const rows=await db.select().from(coupons).where(where).orderBy(desc(coupons.createdAt),asc(coupons.id)).limit(query.limit).offset((query.page-1)*query.limit);
  return {rows,pagination:pagination(query,total.total)};
}
export async function listUsage(id,query,environment,now){
  const effective=sql`case when ${redemptions.status}='reserved' and ${redemptions.reservedUntil}<=${now.toISOString()}::timestamptz then 'expired' else ${redemptions.status} end`;
  const where=and(eq(redemptions.couponId,id),eq(orders.environment,environment),query.status?sql`${effective}=${query.status}`:undefined);
  const base=fields=>db.select(fields).from(redemptions).innerJoin(orders,eq(orders.id,redemptions.orderId)).innerJoin(enrollments,eq(enrollments.id,orders.enrollmentId)).leftJoin(courses,eq(courses.id,enrollments.courseId)).leftJoin(masterclasses,eq(masterclasses.id,enrollments.masterclassId)).leftJoin(users,eq(users.id,enrollments.userId)).where(where);
  const [total]=await base({total:count()});
  const rows=await base({redemption:redemptions,effectiveStatus:effective,order:{id:orders.id,finalAmountPaise:orders.finalAmountPaise,couponDiscountPaise:orders.couponDiscountPaise,status:orders.status},course:{id:sql`coalesce(${courses.id},${masterclasses.id})`,title:sql`coalesce(${courses.title},${masterclasses.title})`},student:{id:users.id,name:users.name,email:users.email}}).orderBy(desc(redemptions.createdAt),asc(redemptions.id)).limit(query.limit).offset((query.page-1)*query.limit);
  return {redemptions:rows,pagination:pagination(query,total.total)};
}
