import {z} from "zod";
export {parse,parseId,parseImage,IMAGE_LIMIT,imageTypes} from "../mock-test/question-bank/question-bank.validation.js";
const status=z.enum(["draft","published","archived"]);
const fields={
  title:z.string().trim().min(1).max(180),
  year:z.number().int().min(1900).max(2200),
  examDay:z.number().int().min(1).max(31).nullable(),
  totalQuestions:z.number().int().min(1).max(500),
  durationMinutes:z.number().int().min(1).max(600),
};
export const paperCreate=z.strictObject({...fields,examDay:fields.examDay.optional()});
export const paperUpdate=z.strictObject({...fields,status}).partial().refine(v=>Object.keys(v).length>0,"Provide at least one field.");
export const paperQuery=z.object({page:z.coerce.number().int().min(1).max(100000).default(1),limit:z.coerce.number().int().min(1).max(100).default(20),search:z.string().trim().max(180).default(""),year:z.coerce.number().int().min(1900).max(2200).optional(),status:status.optional()});
const optionId=z.number().int().min(1).max(2147483647);
const questionFields={
  questionText:z.string().trim().min(1).max(10000),
  options:z.array(z.strictObject({id:optionId,text:z.string().trim().min(1).max(2000)})).min(2).max(8).refine(v=>new Set(v.map(o=>o.id)).size===v.length,"Option IDs must be unique."),
  correctOptionId:optionId,
  difficulty:z.enum(["easy","medium","hard"]),
  marks:z.number().int().min(1).max(100),
  explanation:z.string().trim().max(10000).nullable(),
};
export const questionCreate=z.strictObject({...questionFields,marks:questionFields.marks.default(1),explanation:questionFields.explanation.optional()})
 .refine(v=>v.options.some(o=>o.id===v.correctOptionId),"Correct option must match an option ID.");
export const questionUpdate=z.strictObject(questionFields).partial().refine(v=>Object.keys(v).length>0,"Provide at least one field.")
 .refine(v=>(v.options===undefined)===(v.correctOptionId===undefined),"Send options and correctOptionId together.")
 .refine(v=>!v.options||v.options.some(o=>o.id===v.correctOptionId),"Correct option must match an option ID.");
export const orderInput=z.strictObject({direction:z.enum(["up","down"])});
export const assignInput=z.strictObject({paperIds:z.array(z.string().uuid()).min(1).max(100).transform(v=>v.map(id=>id.toLowerCase())).refine(v=>new Set(v).size===v.length,"Duplicate paper IDs.")});
export const assignmentUpdate=z.strictObject({displayOrder:z.number().int().min(1).max(2147483647)});
