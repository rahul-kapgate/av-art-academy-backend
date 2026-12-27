import { z } from "zod";

const date = z.iso.date().refine(v => v >= "1900-01-01" && v <= "9999-12-30", "Invalid date.");
export const studentQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(255).default(""),
  courseId: z.string().uuid().optional(),
  accountStatus: z.enum(["active", "suspended", "pending_deletion"]).optional(),
  enrollmentStatus: z.enum(["enrolled", "not_enrolled", "active_access"]).optional(),
  from: date.optional(),
  to: date.optional(),
}).refine(v => !v.from || !v.to || v.from <= v.to, "Start date must be on or before end date.");

// History is scoped by the path UUID, not a caller-supplied search string.
export const studentLiveQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  courseId: z.string().uuid().optional(),
  status: z.enum(["in_progress","submitted","expired"]).optional(),
  from: date.optional(),
  to: date.optional(),
}).refine(v => !v.from || !v.to || v.from <= v.to, "Start date must be on or before end date.");

const reason = z.string().trim().min(1).max(500);
export const studentStatusInput = z.strictObject({ status: z.enum(["active","suspended"]), reason });
export const studentRevokeInput = z.strictObject({ reason });
