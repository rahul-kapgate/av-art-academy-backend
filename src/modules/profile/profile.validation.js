import { z } from "zod";

// Only the name can be edited in this phase. Reject all extra properties.
export const updateProfileInput = z.strictObject({
  name: z.string().trim().min(2, "Name must contain at least 2 characters.")
    .max(100, "Name cannot exceed 100 characters.")
    .refine(value => !/[\p{Cc}\p{Cs}]/u.test(value), "Name cannot contain control characters."),
});
