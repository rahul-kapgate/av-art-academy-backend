import {z} from "zod";
import {installmentPlan} from "../enrollment/enrollment.validation.js";
export {parse,parseId} from "../resources/resource.validation.js";
const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const amount=z.string().regex(/^\d{1,13}$/);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const methods=["cash","upi","bank_transfer","other"];
export const planInput=z.strictObject({installments:installmentPlan});
export const dueInput=z.strictObject({dueDate:date});
export const paymentInput=z.strictObject({
  paymentId:uuid,amountPaise:amount,method:z.enum(methods),
  installmentId:uuid.optional(),offlineReference:z.string().trim().min(1).max(180).optional(),
  paidAt:z.string().datetime({offset:true}),
}).refine(v=>!["upi","bank_transfer"].includes(v.method)||!!v.offlineReference,"Transaction reference is required for UPI and bank transfers.");
const page={page:z.coerce.number().int().min(1).max(100000).default(1),limit:z.coerce.number().int().min(1).max(100).default(20)};
const filters={...page,search:z.string().trim().max(200).default(""),courseId:uuid.optional(),orderId:uuid.optional(),userId:uuid.optional()};
export const installmentQuery=z.strictObject({...filters,status:z.enum(["pending","partially_paid","paid","overdue"]).optional(),dueFrom:date.optional(),dueTo:date.optional()});
export const paymentQuery=z.strictObject({...filters,method:z.string().trim().regex(/^[a-z_]{1,20}$/).optional(),provider:z.enum(["offline","razorpay"]).optional(),status:z.enum(["pending","succeeded","failed","cancelled"]).optional(),transactionType:z.enum(["collection","refund"]).optional()});
