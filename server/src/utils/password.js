import { z } from "zod";

// Staff password policy: at least 8 characters, with at least one letter and one number,
// and not one of the most common passwords.
const COMMON = new Set(["password", "password1", "12345678", "123456789", "qwerty123", "admin123", "letmein1", "welcome1", "iloveyou1"]);

export const PASSWORD_RULE = "at least 8 characters, including a letter and a number";

export const passwordSchema = z
  .string()
  .min(8, `Password must be ${PASSWORD_RULE}`)
  .max(128, "Password is too long")
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), `Password must be ${PASSWORD_RULE}`)
  .refine((p) => !COMMON.has(p.toLowerCase()), "This password is too common — choose another");
