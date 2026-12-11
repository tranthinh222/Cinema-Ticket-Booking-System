import { z } from 'zod';
import { MAX_PASSWORD_BYTES } from './password.js';
import { ROLES } from './roles.js';

export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

const loginPasswordSchema = z.string().min(1)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES, 'Password is too long');

// Unknown fields are rejected, like every other request body of the API.
export const loginBody = z.strictObject({
  email: emailSchema,
  password: loginPasswordSchema,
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
