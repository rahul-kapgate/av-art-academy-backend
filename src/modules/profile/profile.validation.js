import { z } from "zod";

const mobile = z.string().trim()
  .regex(/^\+[1-9]\d{7,14}$/, "Enter a mobile number with country code, for example +919876543210.")
  .nullable();

// Email and picture have dedicated endpoints. Reject all extra properties.
export const updateProfileInput = z.strictObject({
  name: z.string().trim().min(2, "Name must contain at least 2 characters.")
    .max(100, "Name cannot exceed 100 characters.")
    .refine(value => !/[\p{Cc}\p{Cs}]/u.test(value), "Name cannot contain control characters.")
    .optional(),
  // null removes the number. It is contact information only, never a login method.
  mobile: mobile.optional(),
}).refine(input => Object.keys(input).length > 0, "Provide a name or mobile number.");

export const emailChangeInput = z.strictObject({
  newEmail: z.string().trim().max(255, "Email address is too long.").email("Enter a valid email address.")
    .transform(value => value.toLowerCase()),
  password: z.string().min(1, "Enter your current password.").max(128, "Current password is incorrect."),
});
export const emailVerifyInput = z.strictObject({
  requestId: z.string().uuid("Invalid verification request."),
  otp: z.string().regex(/^\d{6}$/, "Enter the 6-digit verification code."),
});
