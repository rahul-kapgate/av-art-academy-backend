import {db} from "../../config/database.js";
import {env} from "../../config/env.js";
import AppError from "../../utils/AppError.js";
import {paise,calendarDate,indiaToday,validateInstallmentPlan,summarizePayments,summarizeInstallment,enrollmentAccessStatus} from "../enrollment/enrollment.pricing.js";
import {createInstallments} from "../enrollment/enrollment.repository.js";
import * as repo from "./payment.repository.js";

const fail=message=>new AppError(message,409);
const invalid=message=>new AppError(message,400);
const missing=message=>new AppError(message,404);
const environment=()=>env.nodeEnv==="production"?"live":"test";
const serialize=value=>JSON.parse(JSON.stringify(value,(_key,v)=>typeof v==="bigint"?v.toString():v));
async function requireOrder(client,id,lock=false){
  const order=await repo.findOrder(client,id,lock);
  if(!order||order.environment!==environment())throw missing("Order not found in this payment environment.");
  return order;
}
async function manualOrder(tx,id){
  const order=await requireOrder(tx,id,true);
  if(order.source!=="manual"||order.status!=="confirmed"||order.finalAmountPaise<=0n)throw fail("Only confirmed, positive manual orders support offline collection or installments.");
  return order;
}
function verifyPlan(order,plan){
  if(order.collectionMode==="installments"&&(plan.length<2||plan.reduce((n,i)=>n+i.amountPaise,0n)!==order.finalAmountPaise))throw fail("Installment plan is inconsistent. Review before recording payments.");
  if(order.collectionMode!=="installments"&&plan.length)throw fail("Unexpected installment schedule.");
}
async function details(client,id){
  const row=await repo.orderContext(client,id);
  if(!row)throw missing("Order not found.");
  const order=row.order,plan=await repo.listPlan(client,id),ledger=await repo.listLedger(client,id),now=new Date();
  const {status:paymentStatus,...balance}=summarizePayments(order.finalAmountPaise,ledger);
  return serialize({...row,enrollment:{...row.enrollment,accessStatus:enrollmentAccessStatus(row.enrollment,now)},order:{...order,...balance,paymentStatus},installments:plan.map(i=>({...i,...summarizeInstallment(i,ledger,now)})),payments:ledger});
}
export async function getOrder(id){await requireOrder(db,id);return details(db,id);}
export async function addPlan(id,input){
  return db.transaction(async tx=>{
    const order=await manualOrder(tx,id);
    if(order.collectionMode!=="full"||(await repo.listPlan(tx,id)).length)throw fail("An installment plan already exists or cannot be created.");
    if((await repo.listLedger(tx,id)).length)throw fail("Cannot convert an order with payment records to installments.");
    const plan=validateInstallmentPlan(order.finalAmountPaise,input);
    await repo.convertOrder(tx,id);
    await createInstallments(tx,plan.map(i=>({...i,orderId:id})));
    return details(tx,id);
  });
}
export async function reschedule(id,installmentId,value){
  const dueDate=calendarDate(value);
  return db.transaction(async tx=>{
    const order=await manualOrder(tx,id),plan=await repo.listPlan(tx,id);
    verifyPlan(order,plan);
    const index=plan.findIndex(i=>i.id===installmentId);
    if(index<0)throw missing("Installment not found on this order.");
    const item=plan[index],ledger=await repo.listLedger(tx,id);
    if(summarizeInstallment(item,ledger).outstandingPaise===0n)throw fail("A paid installment cannot be rescheduled.");
    if((plan[index-1]&&dueDate<plan[index-1].dueDate)||(plan[index+1]&&dueDate>plan[index+1].dueDate))throw invalid("Due dates must stay in installment order.");
    await repo.changeDueDate(tx,installmentId,dueDate);
    return details(tx,id);
  });
}
function normalizedReference(input){
  if(!input.offlineReference)return null;
  const value=input.offlineReference.trim();
  return ["upi","bank_transfer"].includes(input.method)?value.toUpperCase():value;
}
export async function recordPayment(id,input,actorId){
  const amountPaise=paise(input.amountPaise,"Payment amount");
  if(amountPaise===0n)throw invalid("Payment amount must be positive.");
  const settledAt=new Date(input.paidAt);
  if(!Number.isFinite(settledAt.getTime())||settledAt>new Date())throw invalid("Payment date must not be in the future.");
  const offlineReference=normalizedReference(input),installmentId=input.installmentId??null;
  try{
    return await db.transaction(async tx=>{
      const order=await manualOrder(tx,id);
      // Use client-supplied UUID as the receipt identity. Identical retries do not double collect.
      const prior=await repo.findPayment(tx,input.paymentId);
      if(prior){
        if(prior.orderId!==id||prior.environment!==order.environment||prior.provider!=="offline"||prior.transactionType!=="collection"||prior.status!=="succeeded"||prior.installmentId!==installmentId||prior.amountPaise!==amountPaise||prior.method!==input.method||prior.offlineReference!==offlineReference||prior.settledAt?.getTime()!==settledAt.getTime())throw fail("Payment ID already exists with different details.");
        return {created:false,payment:serialize(prior),...(await details(tx,id))};
      }
      const plan=await repo.listPlan(tx,id),ledger=await repo.listLedger(tx,id);
      verifyPlan(order,plan);
      if(ledger.some(p=>p.status==="pending"))throw fail("Resolve pending payment attempts before recording a receipt.");
      if(amountPaise>summarizePayments(order.finalAmountPaise,ledger).outstandingPaise)throw fail("Payment exceeds order outstanding balance.");
      if(order.collectionMode==="installments"){
        if(!installmentId)throw invalid("Select an installment for this payment.");
        const item=plan.find(i=>i.id===installmentId);
        if(!item)throw missing("Installment not found on this order.");
        if(amountPaise>summarizeInstallment(item,ledger).outstandingPaise)throw fail("Payment exceeds installment outstanding balance.");
      }else if(installmentId)throw invalid("This order has no installment plan.");
      const row=await repo.addPayment(tx,{id:input.paymentId,orderId:id,installmentId,environment:order.environment,
        transactionType:"collection",provider:"offline",method:input.method,status:"succeeded",amountPaise,currency:"INR",offlineReference,recordedBy:actorId,settledAt});
      return {created:true,payment:serialize(row),...(await details(tx,id))};
    });
  }catch(error){
    if(error.cause?.code==="23505"||error.code==="23505")throw fail("Payment ID or offline transfer reference already exists. Check the existing receipt before retrying.");
    throw error;
  }
}
export async function listInstallments(query){
  if(query.dueFrom)calendarDate(query.dueFrom);
  if(query.dueTo)calendarDate(query.dueTo);
  if(query.dueFrom&&query.dueTo&&query.dueFrom>query.dueTo)throw invalid("Invalid due date range.");
  const data=await repo.listInstallments(query,environment(),indiaToday());
  return serialize({...data,installments:data.installments.map(({installment,enrollment,course,student,paidPaise,outstandingPaise,status})=>({...installment,enrollmentId:enrollment.id,accessStatus:enrollmentAccessStatus(enrollment),course,student,paidPaise,outstandingPaise,status,overdue:status==="overdue"}))});
}
export async function listPayments(query){
  const data=await repo.listPayments(query,environment());
  return serialize({...data,payments:data.payments.map(({payment,enrollment,course,student})=>({...payment,enrollmentId:enrollment.id,course,student}))});
}
