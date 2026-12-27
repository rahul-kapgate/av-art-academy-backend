import test from "node:test";
import assert from "node:assert/strict";
import { receiptNumber, summarizeAccount, summarizeOrder } from "../src/modules/student-payments/student-payments.summary.js";

const now = new Date("2027-02-10T06:00:00Z");
const course = {id:"c",title:"Drawing",slug:"drawing"};
const enrollment = {userId:"u",status:"active",startsAt:new Date("2027-01-01"),expiresAt:null};
const order = (extra={}) => ({order:{id:"o",source:"manual",status:"confirmed",collectionMode:"installments",currency:"INR",
  listPricePaise:1000000n,saleDiscountPaise:100000n,manualDiscountPaise:100000n,couponDiscountPaise:0n,finalAmountPaise:800000n,...extra},enrollment,course});
const plan = [["i1",1,300000n,"2027-01-01"],["i2",2,200000n,"2027-02-09"],["i3",3,300000n,"2027-02-10"]]
  .map(([id,installmentNumber,amountPaise,dueDate]) => ({id,installmentNumber,amountPaise,dueDate}));
const pay = (amountPaise,installmentId=null,transactionType="collection") => ({status:"succeeded",transactionType,amountPaise,installmentId});

test("installment dues separate overdue amounts from the next payment", () => {
  const result = summarizeOrder(order(),plan,[pay(300000n,"i1"),pay(50000n,"i2")],now);
  assert.deepEqual(result.installments.map(item=>item.status),["paid","overdue","pending"]);
  assert.deepEqual([result.discountPaise,result.paidPaise,result.duePaise],[200000n,350000n,450000n]);
  const summary = summarizeAccount([result]);
  assert.deepEqual([summary.paidPaise,summary.duePaise,summary.overduePaise,summary.overdueCount],[350000n,450000n,150000n,1]);
  // Due today is not overdue.
  assert.deepEqual(summary.nextInstallment,{courseTitle:"Drawing",installmentNumber:3,dueDate:"2027-02-10",outstandingPaise:300000n});
});
test("refunded online purchases and unfinished checkouts are not shown as money owed", () => {
  const refunded = summarizeOrder(order({source:"purchase",collectionMode:"full"}),[],[pay(800000n),pay(800000n,null,"refund")],now);
  assert.deepEqual([refunded.paymentStatus,refunded.duePaise,refunded.refundedPaise],["refunded",0n,800000n]);
  const pending = summarizeOrder(order({source:"purchase",status:"pending",collectionMode:"full"}),[],[],now);
  const summary = summarizeAccount([refunded,pending]);
  assert.deepEqual([summary.paidPaise,summary.duePaise,summary.nextInstallment],[0n,0n,null]);
});
test("receipt number is stable and uses the India date", () => {
  assert.equal(receiptNumber("8aa3c69b-158f-4be7-a475-99fc8de548d2",new Date("2027-01-01T20:00:00Z")),"AV-20270102-8AA3C69B158F");
});
