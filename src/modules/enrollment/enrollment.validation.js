import {z} from "zod";
import {couponCode} from "../coupons/coupon.validation.js";
export {parse,parseId} from "../resources/resource.validation.js";
const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const effectiveStatus=z.enum(["pending","active","expired","revoked"]);
const pagination={
  page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(20),
};
export const adminQuery=z.strictObject({...pagination,search:z.string().trim().max(200).default(""),courseId:uuid.optional(),userId:uuid.optional(),status:effectiveStatus.optional(),source:z.enum(["free","manual","purchase"]).optional()});
export const studentQuery=z.strictObject({...pagination,status:effectiveStatus.optional()});
export const studentSearch=z.strictObject({...pagination,search:z.string().trim().max(200).default("")});
export const installmentInput=z.strictObject({amountPaise:z.string().regex(/^\d{1,13}$/),dueDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)});
export const installmentPlan=z.array(installmentInput).min(2).max(120);
export const manualCreate=z.strictObject({
  userId:uuid,courseId:uuid.optional(),masterclassId:uuid.optional(),
  agreedPricePaise:z.string().regex(/^\d{1,13}$/).optional(),
  negotiationReason:z.string().trim().min(1).max(1000).optional(),
  activateAccess:z.boolean(),
  installments:installmentPlan.optional(),
  couponCode:couponCode.optional(),
  allowCouponStack:z.boolean().optional(),
}).refine(v=>Boolean(v.courseId)!==Boolean(v.masterclassId),"Choose exactly one course or masterclass.");
export const emptyBody=z.strictObject({});
export const revokeInput=z.strictObject({reason:z.string().trim().min(1).max(1000)});
export const extendInput=z.strictObject({expiresAt:z.string().datetime({offset:true})});
