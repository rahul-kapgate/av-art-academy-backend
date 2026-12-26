import {createHmac,timingSafeEqual} from "node:crypto";
import {env} from "../../config/env.js";
import AppError from "../../utils/AppError.js";

export function razorpayConfig(){
  const environment=env.nodeEnv==="production"?"live":"test";
  const prefix="RAZORPAY_"+environment.toUpperCase();
  const keyId=process.env[prefix+"_KEY_ID"]?.trim();
  const keySecret=process.env[prefix+"_KEY_SECRET"]?.trim();
  const webhookSecret=process.env[prefix+"_WEBHOOK_SECRET"]?.trim();
  if(!keyId||!keySecret||!webhookSecret||!keyId.startsWith("rzp_"+environment+"_"))throw new AppError("Online payments are not configured for this environment.",503);
  return {environment,keyId,keySecret,webhookSecret};
}
export function validSignature(message,signature,secret){
  if(typeof signature!=="string"||!(/^[0-9a-f]{64}$/i.test(signature)))return false;
  return timingSafeEqual(createHmac("sha256",secret).update(message).digest(),Buffer.from(signature,"hex"));
}
export function validGatewayId(value,prefix){
  return typeof value==="string"&&value.length<=100&&new RegExp("^"+prefix+"_[A-Za-z0-9]+$").test(value);
}
async function call(method,path,body){
  const {keyId,keySecret}=razorpayConfig();
  try{
    const res=await fetch("https://api.razorpay.com/v1"+path,{
      method,headers:{Authorization:"Basic "+Buffer.from(keyId+":"+keySecret).toString("base64"),"Content-Type":"application/json"},
      body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(8000),redirect:"error",
    });
    if(!res.ok)throw new Error("Gateway request rejected");
    return await res.json();
  }catch{
    // Never expose credentials, provider response bodies, or customer payment data.
    throw new AppError("Razorpay request could not be completed. Retry or reconcile the same order.",502);
  }
}
export const gateway={
  async lookupReceipt(receipt){
    const result=await call("GET","/orders?count=100&receipt="+encodeURIComponent(receipt));
    if(!Array.isArray(result.items))throw new AppError("Invalid Razorpay response.",502);
    const matches=result.items.filter(row=>row.receipt===receipt);
    if(matches.length>1)throw new AppError("Multiple gateway orders found. Contact support.",409);
    return matches[0]??null;
  },
  createOrder:(receipt,amount)=>call("POST","/orders",{receipt,amount,currency:"INR",partial_payment:false}),
  order:id=>call("GET","/orders/"+encodeURIComponent(id)),
  payment:id=>call("GET","/payments/"+encodeURIComponent(id)),
  orderPayments:id=>call("GET","/orders/"+encodeURIComponent(id)+"/payments"),
  async refunds(id){
    const all=[];
    for(let skip=0;skip<1000;skip+=100){
      const result=await call("GET","/payments/"+encodeURIComponent(id)+"/refunds?count=100&skip="+skip);
      if(!Array.isArray(result.items))throw new AppError("Invalid refund response.",502);
      all.push(...result.items);
      if(result.items.length<100)return all;
    }
    throw new AppError("Refund list requires manual reconciliation.",409);
  },
};
