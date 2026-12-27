import { z } from "zod";

const uuid = z.string().uuid();
const date = z.iso.date().refine(value => value >= "1900-01-01" && value <= "9999-12-30", "Invalid date.");
export const resultQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(255).default(""),
  courseId: uuid.optional(),
  bankId: uuid.optional(),
  status: z.enum(["in_progress", "submitted", "expired"]).optional(),
  from: date.optional(),
  to: date.optional(),
}).refine(value => !value.from || !value.to || value.from <= value.to, "Start date must be on or before end date.");
