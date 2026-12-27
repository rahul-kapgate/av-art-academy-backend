import { z } from "zod";

export const changePasswordInput = z.strictObject({
  currentPassword: z.string().min(1, "Enter your current password.").max(128, "Current password is incorrect."),
  newPassword: z.string().min(8, "Password must contain at least 8 characters.")
    .max(128, "Password cannot exceed 128 characters."),
  confirmPassword: z.string(),
}).refine(input => input.newPassword === input.confirmPassword, "Passwords do not match.");
