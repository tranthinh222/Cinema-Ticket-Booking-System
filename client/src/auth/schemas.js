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
// New passwords use keyboard characters only (no accents or emoji), like the API.
const KEYBOARD_CHARACTERS = /^[\x20-\x7E]*$/;
const keyboardOnly = "Mật khẩu chỉ gồm chữ không dấu, chữ số và ký tự trên bàn phím (không dấu tiếng Việt, không emoji).";

export const loginSchema = z.object({
  email,
  password: z
    .string()
    .min(1, "Vui lòng nhập mật khẩu.")
    .refine(fitsBcrypt, "Mật khẩu quá dài."),
});

export const registerSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(1, "Vui lòng nhập họ tên.")
      .max(100, "Họ tên tối đa 100 ký tự."),
    email,
    phone: z
      .string()
      .trim()
      .regex(/^(0\d{9})?$/, "Số điện thoại gồm 10 chữ số, bắt đầu bằng 0."),
    password: z
      .string()
      .min(8, "Mật khẩu cần ít nhất 8 ký tự.")
      .regex(KEYBOARD_CHARACTERS, keyboardOnly)
      .refine(fitsBcrypt, "Mật khẩu quá dài."),
    confirm_password: z.string().min(1, "Vui lòng nhập lại mật khẩu."),
  })
  .refine((value) => value.password === value.confirm_password, {
    path: ["confirm_password"],
    message: "Mật khẩu nhập lại chưa khớp.",
    // Also compare while other fields are still invalid.
    when: ({ value }) => Boolean(value?.password && value?.confirm_password),
  });

export const emailSchema = z.object({ email });

const fullName = z.string().trim().min(1, "Vui lòng nhập họ tên.").max(100, "Họ tên tối đa 100 ký tự.");
const phone = z.string().trim().regex(/^(0\d{9})?$/, "Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.");
const newPassword = z.string().min(8, "Mật khẩu cần ít nhất 8 ký tự.").regex(KEYBOARD_CHARACTERS, keyboardOnly).refine(fitsBcrypt, "Mật khẩu quá dài.");

export const profileSchema = z.object({ full_name: fullName, phone });

export const resetPasswordSchema = z
  .object({
    password: newPassword,
    confirm_password: z.string().min(1, "Vui lòng nhập lại mật khẩu mới."),
  })
  .refine((value) => value.password === value.confirm_password, {
    path: ["confirm_password"],
    message: "Mật khẩu nhập lại chưa khớp.",
    when: ({ value }) => Boolean(value?.password && value?.confirm_password),
  });

export const passwordChangeSchema = z
  .object({
    current_password: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại.").refine(fitsBcrypt, "Mật khẩu quá dài."),
    new_password: newPassword,
    confirm_password: z.string().min(1, "Vui lòng nhập lại mật khẩu mới."),
  })
  .refine((value) => value.new_password === value.confirm_password, {
    path: ["confirm_password"],
    message: "Mật khẩu nhập lại chưa khớp.",
    when: ({ value }) => Boolean(value?.new_password && value?.confirm_password),
  })
  .refine((value) => value.new_password !== value.current_password, {
    path: ["new_password"],
    message: "Mật khẩu mới cần khác mật khẩu hiện tại.",
    when: ({ value }) => Boolean(value?.new_password && value?.current_password),
  });

/** Request body for POST /auth/register: no confirmation, no empty phone. */
export function toRegisterBody({ full_name, email, phone, password }) {
  return { full_name, email, password, ...(phone && { phone }) };
}
