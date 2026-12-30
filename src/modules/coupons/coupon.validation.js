import {z} from "zod";
export {parse,parseId} from "../resources/resource.validation.js";

const uuid=z.string().uuid().transform(value=>value.toLowerCase());
export const couponCode=z.string().trim().min(1).max(50).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform(value=>value.toUpperCase());
const amount=z.string().regex(/^\d{1,13}$/);
const date=z.string().datetime({offset:true});
const limit=z.number().int().min(1).max(2147483647);
const fields={
  description:z.string().trim().max(2000).nullable().optional(),
  discountType:z.enum(["percentage","fixed"]),
  percentageBps:z.number().int().min(1).max(10000).nullable().optional(),
  fixedDiscountPaise:amount.nullable().optional(),
  maxDiscountPaise:amount.nullable().optional(),
  minPurchasePaise:amount.optional(),
  scope:z.enum(["all_courses","selected_courses","all_masterclasses"]).optional(),
  courseIds:z.array(uuid).max(500).refine(ids=>new Set(ids).size===ids.length,"Duplicate course IDs.").optional(),
  totalUsageLimit:limit.nullable().optional(),
  perUserLimit:limit.optional(),
  isActive:z.boolean().optional(),
  validFrom:date.optional(),
  validUntil:date.nullable().optional(),
};
export const createInput=z.strictObject({code:couponCode,...fields});
export const updateInput=z.strictObject(fields).partial().refine(input=>Object.keys(input).length>0,"Provide at least one field.");
export const statusInput=z.strictObject({isActive:z.boolean()});
const pages={page:z.coerce.number().int().min(1).max(100000).default(1),limit:z.coerce.number().int().min(1).max(100).default(20)};
export const listQuery=z.strictObject({...pages,search:z.string().trim().max(180).default(""),status:z.enum(["active","inactive","scheduled","expired"]).optional(),courseId:uuid.optional()});
export const usageQuery=z.strictObject({...pages,status:z.enum(["reserved","redeemed","released","expired"]).optional()});
export const studentPreview=z.strictObject({couponCode});
export const adminPreview=z.strictObject({userId:uuid,courseId:uuid.optional(),masterclassId:uuid.optional(),couponCode,agreedPricePaise:amount.optional(),negotiationReason:z.string().trim().min(1).max(1000).optional(),allowCouponStack:z.boolean().optional()}).refine(v=>Boolean(v.courseId)!==Boolean(v.masterclassId),"Choose exactly one course or masterclass.");
