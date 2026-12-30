import {and,asc,eq,desc,sql,ne} from "drizzle-orm";
import {db} from "../../config/database.js";
import {courseEnrollments,courses,enrollmentOrders as orders,payments,couponRedemptions,coupons,paymentWebhookEvents as events} from "../../db/schema.js";
export const findOrder=async(client,id,lock=false)=>{
  const q=client.select().from(orders).where(eq(orders.id,id));
  return (await(lock?q.for("update"):q))[0];
};
import {masterclasses} from "../../db/schema.js";
import {asProduct} from "../enrollment/enrollment.repository.js";
export const context=async(client,id)=>{
 const row=(await client.select({order:orders,enrollment:courseEnrollments,course:courses,session:masterclasses}).from(orders).innerJoin(courseEnrollments,eq(courseEnrollments.id,orders.enrollmentId)).leftJoin(courses,eq(courses.id,courseEnrollments.courseId)).leftJoin(masterclasses,eq(masterclasses.id,courseEnrollments.masterclassId)).where(eq(orders.id,id)))[0];
 if(row?.session)row.course=asProduct(row.session);
 return row;
};
export const pendingOrder=async(client,enrollmentId)=>(await client.select().from(orders).where(and(eq(orders.enrollmentId,enrollmentId),eq(orders.status,"pending"))))[0];
export const confirmedOrder=async(client,enrollmentId)=>(await client.select().from(orders).where(and(eq(orders.enrollmentId,enrollmentId),eq(orders.status,"confirmed"))).orderBy(desc(orders.createdAt)))[0];
export const collection=async(client,id)=>(await client.select().from(payments).where(and(eq(payments.orderId,id),eq(payments.provider,"razorpay"),eq(payments.transactionType,"collection"))))[0];
export const byGatewayOrder=async(client,id,environment)=>(await client.select().from(payments).where(and(eq(payments.gatewayOrderId,id),eq(payments.environment,environment),eq(payments.provider,"razorpay"),eq(payments.transactionType,"collection"))))[0];
export const ledger=(client,id)=>client.select().from(payments).where(eq(payments.orderId,id)).orderBy(asc(payments.createdAt));
export const insertPayment=async(tx,input)=>(await tx.insert(payments).values(input).returning())[0];
export const updatePayment=async(tx,id,input)=>(await tx.update(payments).set({...input,updatedAt:new Date()}).where(eq(payments.id,id)).returning())[0];
export const updateOrder=async(tx,id,input)=>(await tx.update(orders).set({...input,updatedAt:new Date()}).where(eq(orders.id,id)).returning())[0];
export async function reserve(tx,couponId,orderId,now){
  // A Razorpay order remains payable, so keep the slot until settlement.
  // Releasing at a timer while the customer can still pay would oversell coupons.
  await tx.insert(couponRedemptions).values({couponId,orderId,status:"reserved",createdAt:now,reservedUntil:new Date("9999-12-31T00:00:00Z")});
}
export async function redeem(tx,orderId,now){
  const [row]=await tx.select().from(couponRedemptions).where(eq(couponRedemptions.orderId,orderId));
  if(!row)return false;
  await tx.select({id:coupons.id}).from(coupons).where(eq(coupons.id,row.couponId)).for("update");
  if(row.status==="redeemed")return true;
  if(row.status!=="reserved"||row.reservedUntil<=now)throw new Error("Coupon reservation requires reconciliation.");
  await tx.update(couponRedemptions).set({status:"redeemed",redeemedAt:now}).where(eq(couponRedemptions.id,row.id));
  return true;
}
export async function registerEvent(input){
  // Durable metadata, raw payload never stored. Repeated delivery can retry
  // business processing; payment/order locks make those mutations idempotent.
  await db.insert(events).values(input).onConflictDoNothing();
  return (await db.select().from(events).where(and(eq(events.provider,input.provider),eq(events.environment,input.environment),eq(events.eventId,input.eventId))))[0];
}
export async function eventProcessed(row,failed=false){
  // Don't allow a concurrent failure to overwrite a committed successful delivery.
  await db.update(events).set({status:failed?"failed":"processed",processedAt:failed?null:new Date(),attempts:sql`${events.attempts}+1`}).where(and(eq(events.id,row.id),ne(events.status,"processed")));
}
