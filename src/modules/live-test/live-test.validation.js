import { z } from "zod";
import { MOCK_TEST_CONFIG } from "../mock-test/mock-test.config.js";

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const date=z.iso.datetime({offset:true}).transform(v=>new Date(v)).refine(v=>Number.isFinite(v.getTime()),"Invalid date.");
const difficulty=z.strictObject({
  easy:z.number().int().min(0).max(100),
  medium:z.number().int().min(0).max(100),
  hard:z.number().int().min(0).max(100),
}).refine(v=>v.easy+v.medium+v.hard>=1&&v.easy+v.medium+v.hard<=100,"Choose between 1 and 100 questions.");
const courseIds=z.array(uuid).max(100).refine(v=>new Set(v).size===v.length,"Duplicate courses.");
const analysisUrl=z.string().url().max(2048).refine(v=>{
  try { const url=new URL(v);return url.protocol==="https:"&&!url.username&&!url.password; } catch { return false; }
},"Use an HTTPS meeting URL without credentials.").nullable();
const fields={
  bankId:uuid,title:z.string().trim().min(1).max(180),
  description:z.string().trim().max(10000).nullable(),
  startsAt:date,durationMinutes:z.number().int().min(1).max(600),
  difficulty,courseIds,analysisAt:date.nullable(),analysisUrl,
};
export const createInput=z.strictObject({
  ...fields,description:fields.description.optional(),durationMinutes:fields.durationMinutes.default(MOCK_TEST_CONFIG.durationMinutes),
  difficulty:difficulty.default(MOCK_TEST_CONFIG.difficulty),courseIds:courseIds.default([]),
  analysisAt:fields.analysisAt.optional(),analysisUrl:analysisUrl.optional(),
});
export const updateInput=z.strictObject(fields).partial().refine(v=>Object.keys(v).length>0,"Provide a change.");
export const listInput=z.object({
  page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(20),
  status:z.enum(["draft","published","cancelled"]).optional(),
  courseId:uuid.optional(),
});
