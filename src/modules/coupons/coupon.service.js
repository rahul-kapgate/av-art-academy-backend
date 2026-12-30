import {db} from "../../config/database.js";
import {env} from "../../config/env.js";
import AppError from "../../utils/AppError.js";
import {normalizeCouponCode,paise,quoteEnrollment,accessWindow} from "../enrollment/enrollment.pricing.js";
import * as enrollment from "../enrollment/enrollment.repository.js";
import * as repo from "./coupon.repository.js";

const bad=message=>new AppError(message,400);
const conflict=message=>new AppError(message,409);
const missing=()=>new AppError("Coupon not found.",404);
const unavailable=()=>bad("Coupon is invalid, unavailable or not applicable to this course.");
export const paymentEnvironment=()=>env.nodeEnv==="production"?"live":"test";
const serialize=value=>JSON.parse(JSON.stringify(value,(_key,v)=>typeof v==="bigint"?v.toString():v));
const state=(row,now)=>!row.isActive?"inactive":row.validFrom>now?"scheduled":row.validUntil&&row.validUntil<=now?"expired":"active";
const date=value=>{const d=new Date(value);if(!Number.isFinite(d.getTime()))throw bad("Invalid coupon date.");return d;};
const positive=(value,name)=>{const n=paise(value,name);if(n===0n)throw bad(name+" must be positive.");return n;};
function normalize(input,now){
  const {discountType,percentageBps=null,fixedDiscountPaise=null,maxDiscountPaise=null,scope="all_courses",courseIds=[],description=null,totalUsageLimit=null,perUserLimit=1,isActive=true}=input;
  if(discountType==="percentage"){
    if(!Number.isInteger(percentageBps)||percentageBps<1||percentageBps>10000||fixedDiscountPaise!==null)throw bad("Percentage coupons require percentageBps and no fixed discount.");
  }else if(discountType==="fixed"){
    if(fixedDiscountPaise===null||percentageBps!==null||maxDiscountPaise!==null)throw bad("Fixed coupons require fixedDiscountPaise and no percentage or cap.");
  }else throw bad("Invalid discount type.");
  if(scope!=="selected_courses"&&courseIds.length||scope==="selected_courses"&&!courseIds.length)throw bad("Selected-course coupons require courseIds; all-course coupons must not include them.");
  const validFrom=input.validFrom===undefined?now:date(input.validFrom),validUntil=input.validUntil==null?null:date(input.validUntil);
  if(validUntil&&validUntil<=validFrom)throw bad("Coupon expiry must be after its start.");
  return {values:{description,discountType,percentageBps,fixedDiscountPaise:fixedDiscountPaise===null?null:positive(fixedDiscountPaise,"Fixed discount"),maxDiscountPaise:maxDiscountPaise===null?null:positive(maxDiscountPaise,"Maximum discount"),minPurchasePaise:paise(input.minPurchasePaise??0n,"Minimum purchase"),scope,totalUsageLimit,perUserLimit,isActive,validFrom,validUntil},courseIds};
}
async function ensureCourses(tx,ids){
  if((await repo.lockCourses(tx,ids)).length!==ids.length)throw bad("One or more selected courses do not exist.");
}
function formatCoupon(row,now,courseIds,{redeemed,reserved,used}){
  return serialize({...row,courseIds,status:state(row,now),usage:{redeemed,reserved,used,remaining:row.totalUsageLimit===null?null:Math.max(0,row.totalUsageLimit-used)}});
}
async function response(client,row,now){
  return formatCoupon(row,now,await repo.getCourseIds(client,row.id),await repo.usage(client,row.id,paymentEnvironment(),now));
}
export async function create(input,actorId){
  try{
    return await db.transaction(async tx=>{
      const now=new Date(),{values,courseIds}=normalize(input,now);
      await ensureCourses(tx,courseIds);
      const row=await repo.insertCoupon(tx,{...values,code:normalizeCouponCode(input.code),createdBy:actorId});
      await repo.replaceCourses(tx,row.id,courseIds);
      return response(tx,row,now);
    });
  }catch(error){if(error.cause?.code==="23505"||error.code==="23505")throw conflict("Coupon code already exists.");throw error;}
}
export async function update(id,input){
  return db.transaction(async tx=>{
    // When replacing assignments, lock the new courses before locking the coupon.
    if(input.courseIds)await ensureCourses(tx,input.courseIds);
    const current=await repo.findCoupon(tx,"id",id,true);
    if(!current)throw missing();
    const previousIds=await repo.getCourseIds(tx,id);
    const now=new Date(),{values,courseIds}=normalize({...current,courseIds:previousIds,...input},now);
    const currentUsage=await repo.usage(tx,id,paymentEnvironment(),now);
    if(values.totalUsageLimit!==null&&values.totalUsageLimit<currentUsage.used)throw conflict("Total usage limit cannot be below consumed and reserved uses.");
    const row=await repo.updateCoupon(tx,id,values);
    if(input.courseIds)await repo.replaceCourses(tx,id,courseIds);
    return response(tx,row,now);
  });
}
export async function setStatus(id,isActive){
  return db.transaction(async tx=>{
    if(!await repo.findCoupon(tx,"id",id,true))throw missing();
    return response(tx,await repo.updateCoupon(tx,id,{isActive}),new Date());
  });
}
export async function get(id){
  const row=await repo.findCoupon(db,"id",id);
  if(!row)throw missing();
  return response(db,row,new Date());
}
export async function list(query){
  const now=new Date(),{rows,pagination}=await repo.listCoupons(query,now);
  const {coursesByCoupon,usageByCoupon}=await repo.listMetadata(db,rows.map(row=>row.id),paymentEnvironment(),now);
  return {coupons:rows.map(row=>formatCoupon(row,now,coursesByCoupon.get(row.id)??[],usageByCoupon.get(row.id)??{redeemed:0,reserved:0,used:0})),pagination};
}
export async function history(id,query){
  if(!await repo.findCoupon(db,"id",id))throw missing();
  return serialize(await repo.listUsage(id,query,paymentEnvironment(),new Date()));
}

// Shared by previews and order creation. Must be called inside a transaction
// after locking the student and course. Keep this lock until the redemption
// is committed; all future reservation/release/confirmation writers must use
// the same coupon-row lock before changing redemption usage.
export async function eligibleCoupon(tx,{code,userId,courseId,mc=false,environment=paymentEnvironment()}){
  const row=await repo.findCoupon(tx,"code",normalizeCouponCode(code),true);
  const now=new Date();
  if(!row||state(row,now)!=="active")throw unavailable();
  if((row.scope==="all_masterclasses")!==mc)throw unavailable();
  if(row.scope==="selected_courses"&&!(await repo.getCourseIds(tx,row.id)).includes(courseId))throw unavailable();
  const usage=await repo.usage(tx,row.id,environment,now,userId);
  if(row.totalUsageLimit!==null&&usage.used>=row.totalUsageLimit||usage.userUsed>=row.perUserLimit)throw unavailable();
  return row;
}
export const redeemConfirmed=repo.redeemConfirmed;
export async function preview(input,source){
  const mc=Boolean(input.masterclassId);
  if(mc) input={...input,courseId:input.masterclassId};
  return db.transaction(async tx=>{
    const user=await enrollment.lockStudent(tx,input.userId);
    if(!user||user.accountStatus!=="active"||user.role!=="user")throw new AppError("Active student not found.",404);
    const course=await enrollment.lockCourse(tx,input.courseId,mc);
    if(!course||course.status!=="published"||(source==="purchase"&&course.visibility!=="public"))throw new AppError("Published course not found.",404);
    if(mc&&course.registrationClosesAt<=new Date())throw conflict("Masterclass registration has closed.");
    if(await enrollment.findByPair(tx,input.userId,input.courseId,true,mc))throw conflict("Student already has an enrollment for this course.");
    const now=new Date();
    accessWindow(course,now);
    const coupon=await eligibleCoupon(tx,{code:input.couponCode,userId:input.userId,courseId:input.courseId,mc});
    const quote=quoteEnrollment({course,source,coupon,agreedPricePaise:input.agreedPricePaise,allowCouponStack:input.allowCouponStack,negotiationReason:input.negotiationReason,now:new Date()});
    const {negotiationReason,couponStackOverride,...safe}=quote;
    return serialize({courseId:course.id,...safe,estimated:true});
  });
}
