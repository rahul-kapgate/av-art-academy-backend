import { z } from "zod";
import { parse, parseId, validateFile } from "../../resources/resource.validation.js";
import AppError from "../../../utils/AppError.js";
export { parse, parseId };

const name = z.string().trim().min(1).max(180);
const description = z.string().trim().max(10000).nullable();
const bankStatus = z.enum(["active", "archived"]);
const questionStatus = z.enum(["draft", "published", "archived"]);
const difficulty = z.enum(["easy", "medium", "hard"]);
const questionText = z.string().trim().min(1).max(10000);
const optionId = z.number().int().min(1).max(2147483647);
const options = z.array(z.strictObject({id:optionId,text:z.string().trim().min(1).max(2000)}))
  .min(2).max(8).refine(items => new Set(items.map(item=>item.id)).size===items.length, "Option IDs must be unique.");

export const bankCreate = z.strictObject({name,description:description.optional()});
export const bankUpdate = z.strictObject({name:name.optional(),description:description.optional(),status:bankStatus.optional()})
  .refine(value=>Object.keys(value).length>0,"Provide at least one field.");
const baseQuery = {
  page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(20),
  search:z.string().trim().max(200).default(""),
};
export const bankQuery = z.object({...baseQuery,status:bankStatus.optional()});
export const questionQuery = z.object({...baseQuery,status:questionStatus.optional(),difficulty:difficulty.optional(),
  images:z.enum(["with","without"]).optional()});

export const questionCreate = z.strictObject({
  questionText,options,correctOptionId:optionId,difficulty,explanation:description.optional(),
  status:questionStatus.default("draft"),
}).refine(value=>value.options.some(option=>option.id===value.correctOptionId),"Correct option must match an option ID.");
export const questionUpdate = z.strictObject({
  questionText:questionText.optional(),options:options.optional(),correctOptionId:optionId.optional(),
  difficulty:difficulty.optional(),explanation:description.optional(),status:questionStatus.optional(),
}).refine(value=>Object.keys(value).length>0,"Provide at least one field.")
  .refine(value=>(value.options===undefined)===(value.correctOptionId===undefined),"Send options and correctOptionId together.")
  .refine(value=>!value.options || value.options.some(option=>option.id===value.correctOptionId),"Correct option must match an option ID.");
export const bankAssignment = z.strictObject({bankId:z.string().uuid().transform(value=>value.toLowerCase())});

export const IMAGE_LIMIT=5*1024*1024;
export const imageTypes=["image/jpeg","image/png","image/webp"];
export function parseImage(bytes,mimeType,fileName) {
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>IMAGE_LIMIT||!imageTypes.includes(mimeType)) {
    throw new AppError("Choose a JPEG, PNG or WebP image up to 5 MB.",400);
  }
  return validateFile(bytes,mimeType,fileName);
}
