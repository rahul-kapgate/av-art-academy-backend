import {z} from "zod";
import {couponCode} from "../coupons/coupon.validation.js";
export {parse,parseId} from "../resources/resource.validation.js";
const uuid=z.string().uuid().transform(value=>value.toLowerCase());
const gatewayId=prefix=>z.string().max(100).regex(new RegExp("^"+prefix+"_[A-Za-z0-9]+$"));
export const checkoutInput=z.strictObject({couponCode:couponCode.optional()});
export const verifyInput=z.strictObject({
  orderId:uuid,
  razorpay_order_id:gatewayId("order"),
  razorpay_payment_id:gatewayId("pay"),
  razorpay_signature:z.string().regex(/^[a-fA-F0-9]{64}$/),
});
