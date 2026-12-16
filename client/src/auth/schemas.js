import { z } from "zod";

// Same limits as services/api/src/auth/schemas.js; the server stays the authority.
const MAX_PASSWORD_BYTES = 72;
const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Vui lòng nhập email.")
  .max(254, "Email quá dài.")
  .pipe(z.email("Email không hợp lệ."));
const fitsBcrypt = (value) =>
  new TextEncoder().encode(value).length <= MAX_PASSWORD_BYTES;

export const loginSchema = z.object({
  email,
  password: z
    .string()
    .min(1, "Vui lòng nhập mật khẩu.")
    .refine(fitsBcrypt, "Mật khẩu quá dài."),
});

export const emailSchema = z.object({ email });
