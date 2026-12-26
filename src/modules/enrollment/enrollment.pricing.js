import AppError from "../../utils/AppError.js";

// All returned monetary values are bigint paise. Serialize them as strings at API boundaries.
export const MAX_AMOUNT_PAISE = 9_000_000_000_000n;
const bad = message => { throw new AppError(message,400); };
const min=(a,b)=>a<b?a:b;
const max=(a,b)=>a>b?a:b;

export function paise(value,label="Amount") {
  let n;
  if(typeof value==="bigint") n=value;
  else if(typeof value==="number"&&Number.isSafeInteger(value)) n=BigInt(value);
  else if(typeof value==="string"&&/^\d{1,16}$/.test(value)) n=BigInt(value);
  else bad(`${label} must be an integer in paise.`);
  if(n<0n||n>MAX_AMOUNT_PAISE)bad(`${label} is outside the supported range.`);
  return n;
}

// The existing Course Management UI stores whole INR rupees. Do not change those prices.
export function rupeesToPaise(value) {
  if(typeof value==="number"&&!Number.isSafeInteger(value))bad("Course price must be a whole rupee amount.");
  return paise(paise(value,"Course price")*100n,"Course price in paise");
}

function validDate(value,label) {
  if(value==null)bad(`${label} is required.`);
  const d=new Date(value);
  if(!Number.isFinite(d.getTime()))bad(`${label} is invalid.`);
  return d;
}

export function normalizeCouponCode(code) {
  if(typeof code!=="string")bad("Coupon code is invalid.");
  const value=code.trim().toUpperCase();
  if(!/^[A-Z0-9][A-Z0-9_-]{0,49}$/.test(value))bad("Coupon code is invalid.");
  return value;
}

// Arithmetic only. The later coupon service must verify course scope and reserve usage
// atomically before creating the order. Do not expose this as an authorization check.
export function calculateCouponDiscount(subtotal,coupon) {
  const base=paise(subtotal,"Coupon subtotal");
  if(!coupon)return 0n;
  const minimum=paise(coupon.minPurchasePaise??0n,"Minimum purchase");
  if(base<minimum)bad("Minimum coupon purchase amount not met.");
  if(base===0n)bad("No amount is payable for this coupon.");
  let discount;
  if(coupon.discountType==="percentage") {
    if(!Number.isInteger(coupon.percentageBps)||coupon.percentageBps<1||coupon.percentageBps>10000)bad("Invalid percentage discount.");
    // Round down to the nearest paise, never exceeding the promised percentage.
    discount=base*BigInt(coupon.percentageBps)/10000n;
    if(coupon.maxDiscountPaise!=null){
      const cap=paise(coupon.maxDiscountPaise,"Maximum discount");
      if(cap===0n)bad("Maximum discount must be positive.");
      discount=min(discount,cap);
    }
  } else if(coupon.discountType==="fixed"){
    discount=paise(coupon.fixedDiscountPaise,"Fixed discount");
    if(discount===0n)bad("Fixed discount must be positive.");
  } else bad("Unsupported coupon discount type.");
  discount=min(discount,base);
  if(discount===0n)bad("Coupon gives no discount for this price.");
  return discount;
}

// Call only with server-read course and coupon data; never accept price snapshots from a student.
// A custom price is an explicit reduction from the current effective catalog price.
export function quoteEnrollment({course,source,agreedPricePaise,coupon=null,allowCouponStack=false,negotiationReason=null,collectionMode="full",now=new Date()}) {
  if(!["free","manual","purchase"].includes(source))bad("Invalid enrollment source.");
  if(course.currency!=="INR")bad("Only INR enrollment is supported.");
  const listPricePaise=rupeesToPaise(course.priceAmount);
  const salePrice=course.salePriceAmount==null?listPricePaise:rupeesToPaise(course.salePriceAmount);
  if(typeof course.isFree!=="boolean"||course.isFree!==(listPricePaise===0n)||salePrice>listPricePaise||
    (course.salePriceAmount!=null&&(salePrice===0n||salePrice>=listPricePaise)))bad("Invalid course price configuration.");
  if(source==="free"&&!course.isFree)bad("Paid courses cannot use free enrollment.");
  if(source==="purchase"&&course.isFree)bad("Use free enrollment for free courses.");
  if(!["full","installments"].includes(collectionMode))bad("Invalid collection mode.");
  if(collectionMode==="installments"&&source!=="manual")bad("Only admin enrollments may use installments.");
  if(source!=="manual"&&(agreedPricePaise!=null||allowCouponStack||negotiationReason!=null))bad("Only admins may negotiate pricing.");
  const agreed=agreedPricePaise==null?salePrice:paise(agreedPricePaise,"Agreed price");
  if(agreed>salePrice)bad("Agreed price cannot exceed the effective course price.");
  const manualDiscountPaise=salePrice-agreed;
  const reason=typeof negotiationReason==="string"?negotiationReason.trim():"";
  if(manualDiscountPaise>0n&&(!reason||reason.length>1000))bad("Provide a negotiation reason of up to 1000 characters.");
  if(coupon&&manualDiscountPaise>0n&&allowCouponStack!==true)bad("Negotiated pricing cannot be combined with a coupon unless explicitly approved.");
  if(coupon){
    const time=validDate(now,"Current time");
    if(coupon.isActive!==true||time<validDate(coupon.validFrom,"Coupon start")||
      (coupon.validUntil!=null&&time>=validDate(coupon.validUntil,"Coupon expiry")))bad("Coupon is inactive or expired.");
  }
  const couponDiscountPaise=calculateCouponDiscount(agreed,coupon);
  const finalAmountPaise=agreed-couponDiscountPaise;
  if(collectionMode==="installments"&&finalAmountPaise===0n)bad("Zero-price orders cannot use installments.");
  return {
    source,collectionMode:finalAmountPaise===0n?"free":collectionMode,currency:"INR",
    listPricePaise,saleDiscountPaise:listPricePaise-salePrice,manualDiscountPaise,
    couponDiscountPaise,finalAmountPaise,couponCodeSnapshot:coupon?normalizeCouponCode(coupon.code):null,
    couponStackOverride:manualDiscountPaise>0n&&couponDiscountPaise>0n,
    negotiationReason:manualDiscountPaise>0n?reason:null,
  };
}

// Compute an expected balance from settled collection/refund ledger entries only.
// Overpayments are surfaced for reconciliation, not silently discarded.
export function summarizePayments(finalAmount,rows) {
  const total=paise(finalAmount,"Order amount");
  let collectedPaise=0n,refundedPaise=0n;
  for(const row of rows){
    if(row.status!=="succeeded")continue;
    const amount=paise(row.amountPaise,"Payment");
    if(row.transactionType==="collection")collectedPaise+=amount;
    else if(row.transactionType==="refund")refundedPaise+=amount;
    else bad("Invalid payment transaction type.");
  }
  if(refundedPaise>collectedPaise)bad("Refund ledger exceeds collections.");
  const paidPaise=collectedPaise-refundedPaise;
  const outstandingPaise=max(0n,total-paidPaise),overpaidPaise=max(0n,paidPaise-total);
  const status=refundedPaise>0n?(paidPaise===0n?"refunded":"partially_refunded"):
    total===0n||paidPaise>=total?"paid":paidPaise>0n?"partially_paid":"unpaid";
  return {collectedPaise,refundedPaise,paidPaise,outstandingPaise,overpaidPaise,status};
}

export function calendarDate(value) {
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))bad("Due date must be YYYY-MM-DD.");
  const date=validDate(value+"T00:00:00.000Z","Due date");
  if(date.toISOString().slice(0,10)!==value||value<"0001-01-01")bad("Invalid due date.");
  return value;
}

export function indiaToday(now=new Date()) {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(validDate(now,"Current time"));
  const get=type=>parts.find(p=>p.type===type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function validateInstallmentPlan(finalAmount,plan) {
  const total=paise(finalAmount,"Order amount");
  if(!Array.isArray(plan)||plan.length<2||plan.length>120||total===0n)bad("Provide 2–120 installments for a positive order amount.");
  let previous="",sum=0n;
  const result=plan.map((row,i)=>{
    const amountPaise=paise(row.amountPaise,"Installment amount"),dueDate=calendarDate(row.dueDate);
    if(amountPaise===0n||dueDate<previous)bad("Installments must be positive and ordered by due date.");
    previous=dueDate;sum+=amountPaise;
    return {installmentNumber:i+1,amountPaise,dueDate};
  });
  if(sum!==total)bad("Installment amounts must add up exactly to the final order amount.");
  return result;
}

export function summarizeInstallment(installment,rows,now=new Date()) {
  // Refund rows must retain the original payment's installmentId in the future service.
  const totals=summarizePayments(installment.amountPaise,rows.filter(r=>r.installmentId===installment.id));
  const overdue=totals.outstandingPaise>0n&&calendarDate(installment.dueDate)<indiaToday(now);
  const status=totals.outstandingPaise===0n?"paid":overdue?"overdue":totals.paidPaise>0n?"partially_paid":"pending";
  return {...totals,status,overdue};
}

export function accessWindow(course,startsAt) {
  const start=validDate(startsAt,"Access start");
  let expiresAt=null;
  if(course.accessType==="duration"){
    if(!Number.isInteger(course.accessDurationDays)||course.accessDurationDays<1)bad("Invalid access duration.");
    expiresAt=validDate(start.getTime()+course.accessDurationDays*86400000,"Access expiry");
  }else if(course.accessType==="fixed_date"){
    expiresAt=validDate(course.accessEndAt,"Course access end");
    if(expiresAt<=start)bad("Course access end date has passed.");
  }else if(course.accessType!=="lifetime")bad("Invalid access type.");
  return {startsAt:start,expiresAt};
}

export function enrollmentAccessStatus(enrollment,now=new Date()) {
  const time=validDate(now,"Current time");
  if(enrollment.status==="revoked"||enrollment.userId===null)return "revoked";
  if(enrollment.status!=="active"||!enrollment.startsAt||validDate(enrollment.startsAt,"Access start")>time)return "pending";
  if(enrollment.expiresAt!=null&&validDate(enrollment.expiresAt,"Access expiry")<=time)return "expired";
  return "active";
}
