import {createHash} from "node:crypto";
import {db} from "../../config/database.js";
import AppError from "../../utils/AppError.js";
import {quoteEnrollment,accessWindow,enrollmentAccessStatus,summarizePayments} from "../enrollment/enrollment.pricing.js";
import * as enroll from "../enrollment/enrollment.repository.js";
import {eligibleCoupon,paymentEnvironment,redeemConfirmed} from "../coupons/coupon.service.js";
import * as repo from "./checkout.repository.js";
import {runInBackground} from "../../services/email/email.client.js";
import {sendCourseAccessEmail,sendPaymentConfirmedEmail,sendRefundProcessedEmail} from "../../services/email/resend.service.js";
import {gateway,razorpayConfig,validSignature,validGatewayId} from "./razorpay.client.js";

const bad=message=>new AppError(message,400);
const conflict=message=>new AppError(message,409);
const missing=()=>new AppError("Checkout order not found.",404);
const gatewayError=()=>new AppError("Gateway order or payment details do not match. Contact support.",409);
const serialize=value=>JSON.parse(JSON.stringify(value,(_key,v)=>typeof v==="bigint"?v.toString():v));
const amount=value=>Number.isSafeInteger(value)&&value>=0?BigInt(value):null;
const isCaptured=payment=>["captured","refunded"].includes(payment.status);
const isAuthorized=payment=>payment.status==="authorized";
async function getContext(id,userId){
  const data=await repo.context(db,id);
  if(!data||data.order.source!=="purchase"||data.order.environment!==paymentEnvironment()||(userId!==undefined&&data.enrollment.userId!==userId))throw missing();
  return data;
}
function canOfferCheckout(course,enrollment){
  if((course.masterclassId&&course.registrationClosesAt<=new Date())||!enrollment.userId||enrollment.status!=="pending"||course.status!=="published"||course.visibility!=="public")return false;
  try{accessWindow(course,new Date());return true;}catch(error){if(error.statusCode===400)return false;throw error;}
}
async function view(id,userId,{includeCheckout=false,awaitingCapture=false}={}){
  const {order,enrollment,course}=await getContext(id,userId);
  const ledger=await repo.ledger(db,id),collection=ledger.find(row=>row.transactionType==="collection"&&row.provider==="razorpay");
  const {status:paymentStatus,...balance}=summarizePayments(order.finalAmountPaise,ledger);
  const status=order.status==="confirmed"?(balance.outstandingPaise>0n?"refunded":"paid"):order.status==="pending"?(awaitingCapture?"awaiting_capture":"pending"):"cancelled";
  return serialize({
    orderId:order.id,enrollmentId:enrollment.id,courseId:enrollment.courseId,masterclassId:enrollment.masterclassId,status,orderStatus:order.status,paymentStatus,accessStatus:enrollmentAccessStatus(enrollment),
    currency:order.currency,listPricePaise:order.listPricePaise,saleDiscountPaise:order.saleDiscountPaise,couponDiscountPaise:order.couponDiscountPaise,couponCode:order.couponCodeSnapshot,finalAmountPaise:order.finalAmountPaise,...balance,
    checkout:includeCheckout&&userId!==undefined&&status==="pending"&&canOfferCheckout(course,enrollment)&&collection?.gatewayOrderId?{key:razorpayConfig().keyId,order_id:collection.gatewayOrderId,amount:Number(order.finalAmountPaise),currency:"INR"}:null,
  });
}
// A local price snapshot + enrollment + payment intent are committed before
// contacting Razorpay. All local enrollment writers lock student/course first.
async function prepare(userId,courseId,input,mc=false){
  let access=null;
  const result=await db.transaction(async tx=>{
    const user=await enroll.lockStudent(tx,userId);
    if(!user||user.accountStatus!=="active"||user.role!=="user")throw new AppError("Active student not found.",404);
    const course=await enroll.lockCourse(tx,courseId,mc);
    if(mc&&course&&course.registrationClosesAt<=new Date())throw conflict("Registration closed.");
    if(!course)throw new AppError("Course not found.",404);
    let entitlement=await enroll.findByPair(tx,userId,courseId,true,mc);
    if(entitlement){
      if(entitlement.source!=="purchase")throw conflict("An enrollment already exists. Contact support.");
      const existing=await repo.pendingOrder(tx,entitlement.id)||await repo.confirmedOrder(tx,entitlement.id);
      if(!existing||existing.environment!==paymentEnvironment())throw conflict("An enrollment already exists in another payment environment.");
      if(existing.status==="pending"&&entitlement.status!=="pending")throw conflict("This checkout is disabled. Contact support.");
      if(existing.status==="pending"&&input.couponCode!==undefined&&input.couponCode!==existing.couponCodeSnapshot)throw conflict("Checkout price is already locked. Resume the original order.");
      if(existing.status==="pending"&&(course.status!=="published"||course.visibility!=="public"))throw conflict("Course is not currently available for checkout.");
      if(existing.status==="pending")accessWindow(course,new Date());
      return existing;
    }
    if(course.status!=="published"||course.visibility!=="public")throw new AppError("Published public course not found.",404);
    const coupon=input.couponCode?await eligibleCoupon(tx,{code:input.couponCode,userId,courseId,mc}):null;
    const now=new Date(),window=accessWindow(course,now);
    const quote=quoteEnrollment({course,source:"purchase",coupon,now});
    const zero=quote.finalAmountPaise===0n;
    if(!zero){
      razorpayConfig();
      if(quote.finalAmountPaise<100n)throw bad("Online payable amount must be at least ₹1. Contact support.");
    }
    entitlement=await enroll.createEnrollment(tx,{userId,...(mc?{masterclassId:courseId}:{courseId}),source:"purchase",status:zero?"active":"pending",enrolledAt:now,...(zero?window:{startsAt:null,expiresAt:null})});
    const order=await enroll.createOrder(tx,{...quote,enrollmentId:entitlement.id,environment:paymentEnvironment(),status:zero?"confirmed":"pending",confirmedAt:zero?now:null});
    if(coupon){
      if(zero)await redeemConfirmed(tx,coupon.id,order.id,now);
      else await repo.reserve(tx,coupon.id,order.id,now);
    }
    if(!zero)await repo.insertPayment(tx,{orderId:order.id,environment:order.environment,transactionType:"collection",provider:"razorpay",status:"pending",amountPaise:order.finalAmountPaise,currency:"INR"});
    if(zero)access={student:user,course,enrollment:entitlement};
    return order;
  });
  // A coupon covered the full price, so there is no payment to confirm.
  if(access)runInBackground(()=>sendCourseAccessEmail(access));
  return result;
}
function assertOrder(remote,order){
  if(!remote||!validGatewayId(remote.id,"order")||remote.receipt!==order.id||amount(remote.amount)!==order.finalAmountPaise||remote.currency!=="INR"||remote.partial_payment===true)throw gatewayError();
}
// The order UUID is also a unique Razorpay receipt. Recover by receipt before
// creating; never replace receipt on timeout, and serialize local creation
// across processes. Bounded HTTP timeout; no locks held on student/course here.
async function ensureGateway(id){
  return db.transaction(async tx=>{
    const order=await repo.findOrder(tx,id,true),intent=await repo.collection(tx,id);
    if(!order||order.source!=="purchase"||order.environment!==paymentEnvironment()||!intent)throw missing();
    if(intent.gatewayOrderId)return intent.gatewayOrderId;
    if(order.status!=="pending")throw conflict("Order is no longer payable.");
    let remote=await gateway.lookupReceipt(order.id);
    if(!remote){
      try{remote=await gateway.createOrder(order.id,Number(order.finalAmountPaise));}
      catch(error){
        // Remote may have accepted POST despite lost response. Same receipt on retry.
        remote=await gateway.lookupReceipt(order.id);
        if(!remote)throw error;
      }
    }
    assertOrder(remote,order);
    await repo.updatePayment(tx,intent.id,{gatewayOrderId:remote.id});
    return remote.id;
  });
}
export async function createCheckout(userId,courseId,input,mc=false){
  const order=await prepare(userId,courseId,input,mc);
  if(order.status==="confirmed")return view(order.id,userId);
  razorpayConfig();
  await ensureGateway(order.id);
  return reconcile(order.id,userId);
}
export const getCheckout=(id,userId)=>view(id,userId);

// Fetch current, authoritative payment/order status. Both checkout callbacks
// and authenticated webhooks use this path; neither signature alone nor
// "authorized" means money has been captured.
async function fetchPaymentState(id,paymentId){
  const {order}=await getContext(id);
  const local=await repo.collection(db,id);
  if(!local?.gatewayOrderId)throw conflict("Gateway order is not linked yet. Retry.");
  const payment=await gateway.payment(paymentId);
  if(!payment||payment.id!==paymentId||!validGatewayId(payment.id,"pay")||payment.order_id!==local.gatewayOrderId||payment.currency!=="INR"||amount(payment.amount)!==order.finalAmountPaise)throw gatewayError();
  if(!isCaptured(payment))return {awaitingCapture:isAuthorized(payment),settled:false};
  const remote=await gateway.order(local.gatewayOrderId);
  assertOrder(remote,order);
  if(remote.id!==local.gatewayOrderId||remote.status!=="paid"||amount(remote.amount_paid)!==order.finalAmountPaise||amount(remote.amount_due)!==0n)throw conflict("Payment capture is not fully confirmed. Retry.");
  const refunded=amount(payment.amount_refunded);
  if(refunded===null||refunded>order.finalAmountPaise)throw gatewayError();
  const refundRows=refunded>0n||payment.status==="refunded"?await gateway.refunds(payment.id):[];
  const processed=refundRows.filter(r=>r.status==="processed");
  const refundIds=new Set();let processedSum=0n;
  for(const r of processed){
    if(!validGatewayId(r.id,"rfnd")||r.payment_id!==payment.id||r.currency!=="INR"||amount(r.amount)===null||amount(r.amount)===0n||refundIds.has(r.id))throw gatewayError();
    refundIds.add(r.id);processedSum+=amount(r.amount);
  }
  if(processedSum>order.finalAmountPaise||processedSum>refunded)throw gatewayError();
  return {settled:true,payment,processed,refunded};
}
async function settle(id,state){
  const before=await getContext(id);
  // Callback, webhook and reconciliation can all settle the same payment. The
  // locked rows show what is new, so each email is sent only once.
  const {student,course,order,confirmed,accessActive,newRefunds}=await db.transaction(async tx=>{
    // Same lock order as enrollment management; capture never overrides an
    // explicit admin revocation or resurrects a deleted/inactive account.
    const user=before.enrollment.userId?await enroll.lockStudent(tx,before.enrollment.userId):null;
    const course=await enroll.lockCourse(tx,before.enrollment.courseId??before.enrollment.masterclassId,!!before.enrollment.masterclassId);
    const entitlement=await enroll.findById(tx,before.enrollment.id,true);
    const order=await repo.findOrder(tx,id,true);
    const local=await repo.collection(tx,id);
    if(!order||!entitlement||!course||!local||order.environment!==paymentEnvironment()||order.source!=="purchase"||local.gatewayOrderId!==state.payment.order_id||amount(state.payment.amount)!==order.finalAmountPaise)throw gatewayError();
    if(order.status==="cancelled")throw conflict("Captured payment on cancelled order. Manual reconciliation required.");
    if(local.status==="succeeded"&&local.gatewayPaymentId!==state.payment.id)throw conflict("A different payment already settled this order. Contact support.");
    const now=new Date(),newRefunds=[],confirmed=order.status!=="confirmed";
    let accessActive=false;
    if(local.status!=="succeeded"){
      await repo.updatePayment(tx,local.id,{status:"succeeded",gatewayPaymentId:state.payment.id,method:typeof state.payment.method==="string"?state.payment.method.slice(0,20):null,settledAt:now});
    }
    if(confirmed){
      if(order.couponDiscountPaise>0n&&!await repo.redeem(tx,id,now))throw conflict("Coupon reservation missing. Manual reconciliation required.");
      await repo.updateOrder(tx,id,{status:"confirmed",confirmedAt:now});
    }
    const ledger=await repo.ledger(tx,id);
    const existingRefunds=new Set(ledger.filter(row=>row.transactionType==="refund").map(row=>row.gatewayRefundId));
    for(const refund of state.processed){
      if(existingRefunds.has(refund.id))continue;
      await repo.insertPayment(tx,{orderId:id,originalPaymentId:local.id,environment:order.environment,transactionType:"refund",provider:"razorpay",status:"succeeded",gatewayPaymentId:state.payment.id,gatewayRefundId:refund.id,amountPaise:amount(refund.amount),currency:"INR",settledAt:now});
      newRefunds.push(refund);
    }
    const balance=summarizePayments(order.finalAmountPaise,await repo.ledger(tx,id));
    // Any processed refund on an online full-payment purchase suspends access.
    // Never auto-restore revoked access; refund initiation remains a dashboard action.
    if(balance.refundedPaise>0n&&entitlement.status!=="revoked"){
      await enroll.updateEnrollment(tx,entitlement.id,{status:"revoked",revokedAt:now,revocationReason:"Razorpay refund processed."});
    }else if(entitlement.status==="pending"&&balance.outstandingPaise===0n&&state.refunded===0n&&user?.accountStatus==="active"&&user.role==="user"&&entitlement.userId===user.id&&course.status==="published"){
      // A fixed-date course may have ended while payment was pending. Record
      // funds regardless, leave access pending for admin reconciliation.
      let window;
      try{window=accessWindow(course,now);}catch(error){if(error.statusCode!==400)throw error;}
      if(window){
        await enroll.updateEnrollment(tx,entitlement.id,{status:"active",...window});
        accessActive=true;
      }
    }
    return {student:user,course,order,confirmed,accessActive,newRefunds};
  });
  if(!student)return;
  if(newRefunds.length){
    const amountPaise=newRefunds.reduce((total,refund)=>total+amount(refund.amount),0n);
    runInBackground(()=>sendRefundProcessedEmail({student,course,order,refundId:newRefunds[0].id,amountPaise}));
  }else if(confirmed)runInBackground(()=>sendPaymentConfirmedEmail({student,course,order,accessActive}));
}
export async function reconcile(id,userId){
  const {order,enrollment,course}=await getContext(id,userId);
  if(order.finalAmountPaise===0n)return view(id,userId);
  const existing=await repo.collection(db,id);
  if(!existing?.gatewayOrderId&&!canOfferCheckout(course,enrollment))return view(id,userId);
  const remoteId=existing?.gatewayOrderId??await ensureGateway(id);
  const remote=await gateway.order(remoteId);assertOrder(remote,order);
  if(remote.id!==remoteId)throw gatewayError();
  // Once paid, use the stored settled payment ID or find it in the order's
  // payment list. An authorized payment is not a reason to open a new checkout.
  const list=await gateway.orderPayments(remoteId);
  if(!Array.isArray(list.items))throw gatewayError();
  const captured=existing?.gatewayPaymentId??list.items.find(isCaptured)?.id;
  if(captured){
    const state=await fetchPaymentState(id,captured);
    if(state.settled)await settle(id,state);
    else if(remote.status==="paid")throw conflict("Paid gateway order needs reconciliation.");
    return view(id,userId,{awaitingCapture:state.awaitingCapture});
  }
  if(remote.status==="paid")throw conflict("Paid gateway order has no visible payment yet. Retry.");
  return view(id,userId,{awaitingCapture:list.items.some(isAuthorized),includeCheckout:true});
}
export async function verify(userId,input){
  await getContext(input.orderId,userId);
  const local=await repo.collection(db,input.orderId);
  if(!local?.gatewayOrderId||local.gatewayOrderId!==input.razorpay_order_id)throw bad("Razorpay order does not match.");
  if(!validSignature(local.gatewayOrderId+"|"+input.razorpay_payment_id,input.razorpay_signature,razorpayConfig().keySecret))throw bad("Invalid payment signature.");
  const state=await fetchPaymentState(input.orderId,input.razorpay_payment_id);
  if(state.settled)await settle(input.orderId,state);
  return view(input.orderId,userId,{awaitingCapture:state.awaitingCapture});
}

export async function handleWebhook(raw,signature,eventId){
  const config=razorpayConfig();
  if(!Buffer.isBuffer(raw)||!validSignature(raw,signature,config.webhookSecret))throw bad("Invalid webhook signature.");
  if(typeof eventId!=="string"||eventId.length<1||eventId.length>180)throw bad("Invalid webhook event ID.");
  let payload;try{payload=JSON.parse(raw.toString("utf8"));}catch{throw bad("Invalid webhook body.");}
  const type=payload?.event;
  if(typeof type!=="string"||!type||type.length>100)throw bad("Invalid webhook event type.");
  const payloadHash=createHash("sha256").update(raw).digest("hex");
  const event=await repo.registerEvent({provider:"razorpay",environment:config.environment,eventId,eventType:type,payloadHash});
  if(event.payloadHash!==payloadHash||event.eventType!==type)throw conflict("Webhook event ID has different content.");
  if(event.status==="processed")return {received:true,duplicate:true};
  try{
    if(["payment.captured","order.paid","refund.processed","payment.failed"].includes(type)){
      const entity=payload.payload?.payment?.entity,refund=payload.payload?.refund?.entity;
      const paymentId=type==="refund.processed"?refund?.payment_id:entity?.id;
      if(!validGatewayId(paymentId,"pay"))throw bad("Missing webhook payment.");
      let remoteOrderId=entity?.order_id;
      if(!remoteOrderId&&type==="refund.processed")remoteOrderId=(await gateway.payment(paymentId))?.order_id;
      if(!validGatewayId(remoteOrderId,"order"))throw bad("Missing webhook order.");
      const local=await repo.byGatewayOrder(db,remoteOrderId,config.environment);
      if(local){
        // A failed attempt does not cancel the order or downgrade a success.
        if(type!=="payment.failed"){
          const state=await fetchPaymentState(local.orderId,paymentId);
          if(!state.settled)throw conflict("Payment is not captured yet. Retry.");
          if(type==="refund.processed"&&!state.processed.some(row=>row.id===refund?.id))throw conflict("Refund is not visible yet. Retry.");
          await settle(local.orderId,state);
        }
      }else{
        // Orders from another application/account use may share this webhook.
        // Check the receipt to distinguish an unlinked local checkout from an
        // unrelated order. Return retryable failure for known local orders.
        const remote=await gateway.order(remoteOrderId);
        if(typeof remote.receipt==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(remote.receipt)){
          const context=await repo.context(db,remote.receipt);
          if(context?.order.environment===config.environment&&context.order.source==="purchase")throw conflict("Local gateway order not linked. Retry checkout/reconciliation.");
        }
      }
    }
    await repo.eventProcessed(event);
    return {received:true,duplicate:false};
  }catch(error){
    await repo.eventProcessed(event,true);
    throw error;
  }
}
