import {db} from "../../config/database.js";
import {env} from "../../config/env.js";
import AppError from "../../utils/AppError.js";
import {quoteEnrollment,accessWindow,enrollmentAccessStatus,summarizePayments,validateInstallmentPlan,summarizeInstallment} from "./enrollment.pricing.js";
import * as repo from "./enrollment.repository.js";
import {eligibleCoupon,redeemConfirmed} from "../coupons/coupon.service.js";
import {runInBackground} from "../../services/email/email.client.js";
import {sendCourseAccessEmail} from "../../services/email/resend.service.js";

const missing=message=>new AppError(message,404),conflict=message=>new AppError(message,409);
const money=value=>typeof value==="bigint"?value.toString():value;
function serializeOrder(order,rows,student,plan,now){
  const {status:paymentStatus,...summary}=summarizePayments(order.finalAmountPaise,rows);
  const {id,source,status,collectionMode,currency,listPricePaise,saleDiscountPaise,manualDiscountPaise,couponDiscountPaise,finalAmountPaise,couponCodeSnapshot,confirmedAt,createdAt}=order;
  const installments=plan.map(i=>Object.fromEntries(Object.entries({...i,...summarizeInstallment(i,rows,now)}).map(([key,value])=>[key,money(value)])));
  return Object.fromEntries(Object.entries({id,source,status,collectionMode,currency,listPricePaise,saleDiscountPaise,manualDiscountPaise,couponDiscountPaise,finalAmountPaise,couponCodeSnapshot,confirmedAt,createdAt,...summary,paymentStatus,installments,...(!student?{environment:order.environment,couponStackOverride:order.couponStackOverride,negotiationReason:order.negotiationReason,createdBy:order.createdBy}:{})}).map(([key,value])=>[key,money(value)]));
}
async function enrich(client,rows,now,student=false){
  const orders=await repo.listOrders(client,rows.map(r=>r.enrollment.id));
  const payments=await repo.listSettledPayments(client,orders.map(o=>o.id));
  const plans=await repo.listInstallments(client,orders.map(o=>o.id));
  return rows.map(({enrollment,course,student:studentData})=>{
    const related=orders.filter(o=>o.enrollmentId===enrollment.id).map(o=>serializeOrder(o,payments.filter(p=>p.orderId===o.id),student,plans.filter(i=>i.orderId===o.id),now));
    const {enrolledBy,revokedBy,revocationReason,...safe}=enrollment;
    return {...safe,accessStatus:enrollmentAccessStatus(enrollment,now),course,...(!student?{student:studentData,enrolledBy,revokedBy,revocationReason}:{}),orders:related};
  });
}
async function detail(client,id,studentId){
  const row=await repo.details(client,id,studentId);
  if(!row)throw missing("Enrollment not found.");
  return (await enrich(client,[row],new Date(),Boolean(studentId)))[0];
}
export async function listEnrollments(query,studentId){
  const now=new Date(),{rows,pagination}=await repo.list(query,now,studentId);
  return {enrollments:await enrich(db,rows,now,Boolean(studentId)),pagination};
}
export const listStudents=repo.findStudents;
export const getEnrollment=id=>detail(db,id);
export async function getMyCourse(userId,courseId,mc=false){
  const existing=await repo.findByPair(db,userId,courseId,false,mc);
  if(!existing)throw missing("Enrollment not found.");
  const enrollment=await detail(db,existing.id,userId);
  const whatsappContact=!mc&&enrollment.accessStatus==="active" && enrollment.course.status==="published"
    ? await repo.getEnrolledCourseContact(db,userId,courseId)
    : null;
  return {...enrollment,whatsappContact};
}
async function requireStudent(client,id){
  const user=await repo.lockStudent(client,id);
  if(!user||user.role!=="user"||user.accountStatus!=="active")throw missing("Active student not found.");
  return user;
}
async function requireCourse(client,id,publicOnly=false,mc=false){
  const course=await repo.lockCourse(client,id,mc);
  if(!course||course.status!=="published"||(publicOnly&&course.visibility!=="public"))throw missing("Published course not found.");
  return course;
}
// Call only after the transaction has committed.
const emailCourseAccess=access=>runInBackground(()=>sendCourseAccessEmail(access));
function environment(){return env.nodeEnv==="production"?"live":"test";}
async function createConfirmed(tx,{userId,course,quote,activateAccess,actorId,plan=[],coupon=null}){
  const now=new Date();
  // Reject past fixed-date enrollments even if activation is postponed.
  const window=accessWindow(course,now);
  const row=await repo.createEnrollment(tx,{userId,...(course.masterclassId?{masterclassId:course.id}:{courseId:course.id}),source:quote.source,status:activateAccess?"active":"pending",enrolledBy:actorId??null,enrolledAt:now,
    ...(activateAccess?window:{startsAt:null,expiresAt:null})});
  const order=await repo.createOrder(tx,{...quote,enrollmentId:row.id,environment:environment(),status:"confirmed",confirmedAt:now,createdBy:actorId??null});
  if(coupon)await redeemConfirmed(tx,coupon.id,order.id,now);
  if(plan.length)await repo.createInstallments(tx,plan.map(i=>({...i,orderId:order.id})));
  return row;
}
export async function freeEnroll(userId,courseId,mc=false){
  const {access,...result}=await db.transaction(async tx=>{
    // All enrollment writers take student -> course -> enrollment locks.
    const student=await requireStudent(tx,userId);
    const course=await requireCourse(tx,courseId,true,mc);
    if(mc&&course.registrationClosesAt<=new Date())throw conflict("Masterclass registration has closed.");
    const existing=await repo.findByPair(tx,userId,courseId,true,mc);
    if(existing){
      if(existing.source==="free"&&enrollmentAccessStatus(existing,new Date())==="active")return {created:false,enrollment:await detail(tx,existing.id,userId)};
      throw conflict("An enrollment already exists. Contact the administrator for access or renewal.");
    }
    const quote=quoteEnrollment({course,source:"free"});
    const row=await createConfirmed(tx,{userId,course,quote,activateAccess:true});
    return {created:true,enrollment:await detail(tx,row.id,userId),access:{student,course,enrollment:row}};
  });
  if(access)emailCourseAccess(access);
  return result;
}
export async function manualEnroll(input,adminId){
  const mc=Boolean(input.masterclassId);
  if(mc) input={...input,courseId:input.masterclassId};
  const {access,enrollment}=await db.transaction(async tx=>{
    const student=await requireStudent(tx,input.userId);
    const course=await requireCourse(tx,input.courseId,false,mc);
    if(mc&&course.registrationClosesAt<=new Date())throw conflict("Masterclass registration has closed.");
    if(await repo.findByPair(tx,input.userId,input.courseId,true,mc))throw conflict("Student already has an enrollment for this course.");
    if(input.allowCouponStack&&!input.couponCode)throw new AppError("Coupon code is required for stack approval.",400);
    const coupon=input.couponCode?await eligibleCoupon(tx,{code:input.couponCode,userId:input.userId,courseId:input.courseId,mc}):null;
    const quote=quoteEnrollment({course,source:"manual",agreedPricePaise:input.agreedPricePaise,negotiationReason:input.negotiationReason,coupon,allowCouponStack:input.allowCouponStack,collectionMode:input.installments?"installments":"full",now:new Date()});
    const plan=input.installments?validateInstallmentPlan(quote.finalAmountPaise,input.installments):[];
    const row=await createConfirmed(tx,{userId:input.userId,course,quote,activateAccess:input.activateAccess,actorId:adminId,plan,coupon});
    return {enrollment:await detail(tx,row.id),access:row.status==="active"?{student,course,enrollment:row}:null};
  });
  if(access)emailCourseAccess(access);
  return enrollment;
}
async function lockForChange(tx,id,{requirePublished=true,activeStudent=true}={}){
  const before=await repo.findById(tx,id);
  if(!before)throw missing("Enrollment not found.");
  let student=null;
  if(before.userId){
    if(activeStudent)student=await requireStudent(tx,before.userId);
    else await repo.lockStudent(tx,before.userId);
  }else if(activeStudent)throw conflict("Student account has been deleted.");
  const course=requirePublished?await requireCourse(tx,before.courseId??before.masterclassId,false,!!before.masterclassId):await repo.lockCourse(tx,before.courseId??before.masterclassId,!!before.masterclassId);
  const row=await repo.findById(tx,id,true);
  if(!row||row.userId!==before.userId||row.courseId!==before.courseId||row.masterclassId!==before.masterclassId)throw conflict("Enrollment changed. Retry.");
  return {row,course,student};
}
// Pending online purchases activate only by verified payment reconciliation.
async function requireManualOrFree(tx,row){
  if(!["manual","free"].includes(row.source))throw conflict("Paid purchase enrollment requires payment-aware access management.");
  const orders=await repo.listOrders(tx,[row.id]);
  if(!orders.some(o=>o.status==="confirmed"&&o.source===row.source))throw conflict("Confirmed enrollment order not found.");
}
export async function activate(id){
  const {access,enrollment}=await db.transaction(async tx=>{
    const {row,course,student}=await lockForChange(tx,id);
    await requireManualOrFree(tx,row);
    if(row.status!=="pending")throw conflict("Only pending enrollment can be activated.");
    const active=await repo.updateEnrollment(tx,id,{...accessWindow(course,new Date()),status:"active"});
    return {enrollment:await detail(tx,id),access:{student,course,enrollment:active}};
  });
  emailCourseAccess(access);
  return enrollment;
}
export async function revoke(id,reason,adminId){
  return db.transaction(async tx=>{
    const {row}=await lockForChange(tx,id,{requirePublished:false,activeStudent:false});
    if(row.status==="revoked")throw conflict("Enrollment is already revoked.");
    await repo.updateEnrollment(tx,id,{status:"revoked",revokedAt:new Date(),revokedBy:adminId,revocationReason:reason});
    return detail(tx,id);
  });
}
export async function restore(id){
  return db.transaction(async tx=>{
    const {row,course}=await lockForChange(tx,id);
    if(row.source==="purchase"){
      const orders=await repo.listOrders(tx,[row.id]);
      const order=orders.find(o=>o.status==="confirmed"&&o.source==="purchase"&&o.environment===environment());
      if(!order||!row.startsAt)throw conflict("Reconcile the online payment before restoring access.");
      const ledger=await repo.listSettledPayments(tx,[order.id]);
      if(summarizePayments(order.finalAmountPaise,ledger).outstandingPaise>0n)throw conflict("A refunded or unpaid purchase cannot be restored.");
    }else await requireManualOrFree(tx,row);
    if(row.status!=="revoked")throw conflict("Only revoked enrollment can be restored.");
    const now=new Date();
    if(row.expiresAt&&row.expiresAt<=now)throw conflict("Extend the expired validity before restoring access.");
    const window=row.startsAt?{startsAt:row.startsAt,expiresAt:row.expiresAt}:accessWindow(course,now);
    await repo.updateEnrollment(tx,id,{...window,status:"active",revokedAt:null,revokedBy:null,revocationReason:null});
    return detail(tx,id);
  });
}
export async function extend(id,expiresAt){
  return db.transaction(async tx=>{
    const {row}=await lockForChange(tx,id);
    if(!row.startsAt||!row.expiresAt)throw conflict("Only started, time-limited enrollments can be extended.");
    const expiry=new Date(expiresAt);
    if(expiry<=row.expiresAt||expiry<=new Date())throw conflict("New expiry must be later than the existing expiry and current time.");
    await repo.updateEnrollment(tx,id,{expiresAt:expiry});
    return detail(tx,id);
  });
}
