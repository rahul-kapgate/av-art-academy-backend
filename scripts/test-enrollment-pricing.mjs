import {test} from "node:test";
import assert from "node:assert/strict";
import {quoteEnrollment,rupeesToPaise,paise,validateInstallmentPlan,summarizePayments,summarizeInstallment,accessWindow,enrollmentAccessStatus} from "../src/modules/enrollment/enrollment.pricing.js";

const course={priceAmount:10000n,salePriceAmount:null,isFree:false,currency:"INR",accessType:"lifetime"};
const now=new Date("2026-12-26T12:00:00Z");
const coupon={code:"WELCOME10",isActive:true,discountType:"percentage",percentageBps:1000,validFrom:"2026-12-01T00:00:00Z",validUntil:"2027-01-01T00:00:00Z",minPurchasePaise:0n};

test("rupees to integer paise without fractional or unsafe numbers",()=>{
  assert.equal(rupeesToPaise(10000n),1000000n);
  assert.equal(paise("800000"),800000n);
  assert.throws(()=>rupeesToPaise(1.1));
  assert.throws(()=>paise(-1));
});
test("free and paid enrollment, student cannot set price or installment mode",()=>{
  assert.equal(quoteEnrollment({course:{...course,priceAmount:0n,isFree:true},source:"free"}).finalAmountPaise,0n);
  assert.throws(()=>quoteEnrollment({course,source:"free"}));
  assert.throws(()=>quoteEnrollment({course,source:"purchase",agreedPricePaise:1n}));
  assert.throws(()=>quoteEnrollment({course,source:"purchase",collectionMode:"installments"}));
  assert.equal(quoteEnrollment({course,source:"purchase"}).finalAmountPaise,1000000n);
});
test("manual discount and installment total; invalid discounts rejected",()=>{
  const q=quoteEnrollment({course,source:"manual",agreedPricePaise:800000n,negotiationReason:"Agreed admission price",collectionMode:"installments"});
  assert.equal(q.manualDiscountPaise,200000n);
  assert.equal(q.finalAmountPaise,800000n);
  assert.throws(()=>quoteEnrollment({course,source:"manual",agreedPricePaise:800000n}));
  assert.throws(()=>quoteEnrollment({course,source:"manual",agreedPricePaise:1000001n}));
  const plan=[{amountPaise:300000n,dueDate:"2026-12-26"},{amountPaise:200000n,dueDate:"2027-01-10"},{amountPaise:300000n,dueDate:"2027-01-25"}];
  assert.deepEqual(validateInstallmentPlan(q.finalAmountPaise,plan).map(x=>x.installmentNumber),[1,2,3]);
  assert.throws(()=>validateInstallmentPlan(700000n,plan));
  assert.throws(()=>validateInstallmentPlan(800000n,[...plan.slice(0,2),{...plan[2],dueDate:"2027-02-30"}]));
  assert.throws(()=>validateInstallmentPlan(800000n,plan.toReversed()));
});
test("sale, percentage, cap, fixed discounts and zero payable",()=>{
  const c={...course,salePriceAmount:9000n};
  const q=quoteEnrollment({course:c,source:"purchase",coupon,now});
  assert.equal(q.saleDiscountPaise,100000n);
  assert.equal(q.couponDiscountPaise,90000n);
  assert.equal(q.finalAmountPaise,810000n);
  assert.equal(quoteEnrollment({course:c,source:"purchase",coupon:{...coupon,maxDiscountPaise:50000n},now}).finalAmountPaise,850000n);
  assert.equal(quoteEnrollment({course:c,source:"purchase",coupon:{...coupon,discountType:"fixed",fixedDiscountPaise:100000n},now}).finalAmountPaise,800000n);
  assert.equal(quoteEnrollment({course:c,source:"purchase",coupon:{...coupon,percentageBps:10000},now}).collectionMode,"free");
  assert.throws(()=>quoteEnrollment({course:c,source:"purchase",coupon:{...coupon,minPurchasePaise:950000n},now}));
  assert.throws(()=>quoteEnrollment({course:c,source:"purchase",coupon,now:new Date("2027-01-01")}));
});
test("negotiated price plus coupon requires explicit admin approval",()=>{
  const params={course,source:"manual",agreedPricePaise:800000n,negotiationReason:"Admission offer",coupon,now};
  assert.throws(()=>quoteEnrollment(params));
  const q=quoteEnrollment({...params,allowCouponStack:true});
  assert.equal(q.finalAmountPaise,720000n);
  assert.equal(q.couponStackOverride,true);
});
test("settled payments only, partial refund and overpayment are visible",()=>{
  const receipt={status:"succeeded",transactionType:"collection",amountPaise:300000n};
  const pending={...receipt,status:"pending"};
  assert.equal(summarizePayments(800000n,[receipt,pending]).outstandingPaise,500000n);
  assert.equal(summarizePayments(800000n,[receipt,{...receipt,transactionType:"refund",amountPaise:100000n}]).status,"partially_refunded");
  assert.equal(summarizePayments(200000n,[receipt]).overpaidPaise,100000n);
  assert.throws(()=>summarizePayments(800000n,[{...receipt,transactionType:"refund"}]));
});
test("installment overdue after midnight IST, unrelated payments excluded",()=>{
  const item={id:"inst-1",amountPaise:200000n,dueDate:"2027-01-10"};
  const rows=[{installmentId:"inst-1",status:"succeeded",transactionType:"collection",amountPaise:100000n},{installmentId:"inst-2",status:"succeeded",transactionType:"collection",amountPaise:200000n}];
  assert.equal(summarizeInstallment(item,rows,new Date("2027-01-10T18:29:59Z")).status,"partially_paid");
  assert.equal(summarizeInstallment(item,rows,new Date("2027-01-10T18:30:00Z")).status,"overdue");
  assert.equal(summarizeInstallment(item,[...rows,rows[0]],new Date("2027-01-11")).status,"paid");
});
test("course access validity independent of payments",()=>{
  assert.equal(accessWindow(course,now).expiresAt,null);
  const dates=accessWindow({...course,accessType:"duration",accessDurationDays:30},now);
  assert.equal(dates.expiresAt.toISOString(),"2027-01-25T12:00:00.000Z");
  assert.equal(enrollmentAccessStatus({status:"active",userId:"student",...dates},dates.expiresAt),"expired");
  assert.equal(enrollmentAccessStatus({status:"active",userId:"student",...dates},now),"active");
  assert.equal(enrollmentAccessStatus({status:"revoked",userId:"student",...dates},now),"revoked");
  assert.equal(enrollmentAccessStatus({status:"active",userId:null,...dates},now),"revoked");
  assert.throws(()=>accessWindow({...course,accessType:"fixed_date",accessEndAt:now},now));
});
