import { z } from 'zod';
import { loginPasswordSchema, MIN_PASSWORD_LENGTH, publicUserSchema } from '../auth/schemas.js';
import { ROLES } from '../auth/roles.js';
import { paginationQuerySchema } from '../middlewares/paginate.js';

const pgIntegerMax = 2_147_483_647;
const id = z.number().int().min(1).max(pgIntegerMax);
const numericParam = z.string().regex(/^\d+$/).transform(Number).pipe(id)
  .meta({ type: 'integer', minimum: 1, maximum: pgIntegerMax });

const fullName = z.string().trim().min(1).max(100);
// Same rule as sign-up. An empty string or null removes the number.
const phone = z.union([
  z.string().trim().regex(/^0\d{9}$/, 'Phone must be 10 digits starting with 0'),
  z.literal('').transform(() => null),
  z.null(),
]);

const atLeastOne = (body) => Object.keys(body).length > 0;

// Email, role and cinema are not editable here: unknown fields are rejected.
export const profilePatchBody = z.strictObject({
  full_name: fullName.optional(),
  phone: phone.optional(),
}).refine(atLeastOne, 'Send full_name or phone');

export const passwordChangeBody = z.strictObject({
  current_password: loginPasswordSchema,
  new_password: loginPasswordSchema.min(MIN_PASSWORD_LENGTH),
}).refine(({ current_password: current, new_password: next }) => current !== next, {
  path: ['new_password'],
  message: 'The new password must differ from the current one',
});

export const USER_STATUSES = Object.freeze(['active', 'disabled']);

export const adminUserListQuery = paginationQuerySchema.safeExtend({
  // Matches part of the email or the full name, case-insensitively.
  q: z.string().trim().min(1).max(100).refine((value) => !value.includes('\0')).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  cinema_id: numericParam.optional(),
}).strict();

export const adminUserParams = z.strictObject({ id: numericParam });

// Staff and managers work in one cinema; customers and admins in none (users_cinema_by_role).
export const adminUserPatchBody = z.strictObject({
  role: z.enum(ROLES).optional(),
  cinema_id: id.nullable().optional(),
  disabled: z.boolean().optional(),
}).refine(atLeastOne, 'Send role, cinema_id or disabled');

export const adminUserSchema = publicUserSchema.extend({
  cinema_name: z.string().nullable(),
  disabled: z.boolean(),
  locked: z.boolean(),
  created_at: z.iso.datetime(),
}).meta({ id: 'AdminUser' });

export const passwordChangedSchema = z.object({
  message: z.string(),
  // Every session was signed out, this one included: sign in again with the new password.
  sessions_revoked: z.literal(true),
});
