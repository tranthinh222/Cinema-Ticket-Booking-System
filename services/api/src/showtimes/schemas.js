import { z } from 'zod';

const pgIntegerMax = 2_147_483_647;
const id = z.number().int().min(1).max(pgIntegerMax);
const idQuery = z.coerce.number().int().min(1).max(pgIntegerMax);
const timestamp = z.iso.datetime({ offset: true });
const format = z.enum(['2D', '3D', 'IMAX']);

export const showtimeParams = z.strictObject({ id: idQuery });

// from is inclusive and to is exclusive, both compared with starts_at.
export const showtimeListQuery = z.object({
  movie_id: idQuery.optional(),
  cinema_id: idQuery.optional(),
  format: format.optional(),
  status: z.enum(['scheduled', 'on_sale', 'started', 'completed', 'cancelled']).optional(),
  from: timestamp.optional(),
  to: timestamp.optional(),
});

export const showtimeInput = z.strictObject({
  movie_id: id,
  room_id: id,
  format,
  starts_at: timestamp,
});

// status cannot be combined with other fields.
export const showtimePatch = z.strictObject({
  movie_id: id,
  room_id: id,
  format,
  starts_at: timestamp,
  status: z.enum(['on_sale', 'started', 'completed', 'cancelled']),
}).partial()
  .refine((value) => Object.keys(value).length > 0)
  .refine((value) => value.status === undefined || Object.keys(value).length === 1);
