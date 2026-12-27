import { z } from "zod";

const filters = {
  courseId: z.string().uuid("Invalid course.").transform(value => value.toLowerCase()).optional(),
  type: z.enum(["all", "mock", "pyq", "live"]).default("all"),
};
export const performanceQuery = z.strictObject(filters);
export const performanceTestsQuery = z.strictObject({
  ...filters,
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
