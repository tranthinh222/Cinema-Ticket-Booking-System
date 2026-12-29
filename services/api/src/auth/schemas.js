import { z } from 'zod';
import { MAX_PASSWORD_BYTES } from './password.js';
import { ROLES } from './roles.js';

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const loginPasswordSchema = z.string().min(1)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES, 'Password is too long');

// Unknown fields are rejected, like every other request body of the API.
export const loginBody = z.strictObject({
  email: emailSchema,
  password: loginPasswordSchema,
});

export const googleLoginBody = z.strictObject({ credential: z.string().min(1).max(8192) });

export const MIN_PASSWORD_LENGTH = 8;

// A new password uses printable keyboard characters only: no accents, emoji or control
// characters, which differ between keyboards and devices and lock people out.
// Sign-in stays permissive so accounts created earlier can still log in.
export const newPasswordSchema = loginPasswordSchema.min(MIN_PASSWORD_LENGTH)
  .regex(/^[\x20-\x7E]+$/, 'Password must use printable ASCII characters only');

// Public sign-up always creates a customer: `role` is an unknown field here and
// is rejected, so nobody can register as staff or admin.
export const registerBody = z.strictObject({
  email: emailSchema,
  password: newPasswordSchema,
  full_name: z.string().trim().min(1).max(100),
  phone: z.string().trim().regex(/^0\d{9}$/, 'Phone must be 10 digits starting with 0').optional(),
});

export const verifyEmailBody = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid verification token'),
});

export const resendVerificationBody = z.strictObject({ email: emailSchema });

export const forgotPasswordBody = z.strictObject({ email: emailSchema });

export const resetPasswordBody = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid reset token'),
  password: newPasswordSchema,
});

// The only user fields the API ever returns (no password_hash, lock or token data).
export const publicUserSchema = z.object({
  id: z.number().int().positive(),
  email: z.string(),
  full_name: z.string(),
  phone: z.string().nullable(),
  role: z.enum(ROLES),
  cinema_id: z.number().int().positive().nullable(),
  email_verified: z.boolean(),
});

export const loginResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.literal('Bearer'),
  expires_in: z.number().int().positive(),
  user: publicUserSchema,
});

export const registerResponseSchema = z.object({
  user: publicUserSchema,
  // False when the account exists but the email could not be sent: offer a resend.
  verification_email_sent: z.boolean(),
});

export const messageResponseSchema = z.object({ message: z.string() });
