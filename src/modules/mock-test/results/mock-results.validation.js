import { z } from "zod";

const uuid = z.string().uuid();
const date = z.iso.date().refine(value => value >= "1900-01-01" && value <= "9999-12-30", "Invalid date.");
export const practiceResultFields = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(255).default(""),
  courseId: uuid.optional(),
  userId: uuid.optional(),
  status: z.enum(["in_progress", "submitted", "expired"]).optional(),
  from: date.optional(),
  to: date.optional(),
};
export const validDateRange = value => !value.from || !value.to || value.from <= value.to;
export const resultQuery = z.strictObject({...practiceResultFields,bankId:uuid.optional(),attemptType:z.enum(["course","free"]).optional()})
  .refine(validDateRange,"Start date must be on or before end date.");
