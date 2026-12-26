import {z} from "zod";
import {videoProviders} from "./video.provider.js";
export {parse,parseId,parseImage,IMAGE_LIMIT,imageTypes} from "../mock-test/question-bank/question-bank.validation.js";
const status=z.enum(["draft","published","archived"]);
const title=z.string().trim().min(1).max(180);
const description=z.string().trim().max(10000).nullable();
export const sectionCreate=z.strictObject({title,description:description.optional()});
export const sectionUpdate=z.strictObject({title,description,status}).partial().refine(v=>Object.keys(v).length>0,"Provide at least one field.");
export const sectionQuery=z.object({page:z.coerce.number().int().min(1).max(100000).default(1),limit:z.coerce.number().int().min(1).max(100).default(20),search:z.string().trim().max(180).default(""),status:status.optional()});
const lectureFields={
  title,description,
  videoProvider:z.enum(videoProviders),
  videoId:z.string().trim().min(1).max(2048),
  durationSeconds:z.number().int().min(1).max(2147483647).nullable(),
  isFreePreview:z.boolean(),status,
};
export const lectureCreate=z.strictObject({...lectureFields,description:description.optional(),videoProvider:lectureFields.videoProvider.default("youtube"),durationSeconds:lectureFields.durationSeconds.optional(),isFreePreview:lectureFields.isFreePreview.default(false),status:status.default("draft")});
export const lectureUpdate=z.strictObject(lectureFields).partial().refine(v=>Object.keys(v).length>0,"Provide at least one field.").refine(v=>(v.videoProvider===undefined)===(v.videoId===undefined),"Send videoProvider and videoId together.");
export const orderInput=z.strictObject({direction:z.enum(["up","down"])});
export const assignInput=z.strictObject({sectionIds:z.array(z.string().uuid()).min(1).max(100).transform(v=>v.map(id=>id.toLowerCase())).refine(v=>new Set(v).size===v.length,"Duplicate section IDs.")});
export const assignmentUpdate=z.strictObject({displayOrder:z.number().int().min(1).max(2147483647)});
