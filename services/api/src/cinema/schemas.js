import { z } from 'zod';

const pgIntegerMax = 2_147_483_647;
const positiveInteger = z.number().int().min(1).max(pgIntegerMax);
const pathId = z.string().regex(/^\d+$/).transform(Number).pipe(positiveInteger)
  .meta({ type: 'integer', minimum: 1, maximum: pgIntegerMax });
const text = z.string().trim().min(1).refine((value) => !value.includes('\0'));
const timestamp = z.iso.datetime();

// Vietnamese numbers: mobile (10 digits) or landline (11 digits) starting with 0,
// or a 1800/1900 hotline. Spaces and dots are allowed between groups of digits.
export const PHONE_PATTERN = /^(?:0\d{9,10}|1[89]00\d{4,6})$/;
const phone = z.string().trim().transform((value) => value.replace(/[\s.]/g, ''))
  .pipe(z.string().regex(PHONE_PATTERN, 'Phone must be a Vietnamese number such as 0901234567'));

// One letter per row (A-Z) and a screen width a real auditorium can have.
export const MAX_ROOM_ROWS = 26;
export const MAX_ROOM_COLUMNS = 30;

export const cinemaParams = z.object({ cinemaId: pathId });
export const roomParams = cinemaParams.extend({ roomId: pathId });
export const seatParams = roomParams.extend({ seatId: pathId });

export const cinemaInput = z.strictObject({
  name: text,
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  city: text,
  address: text,
  phone: phone.nullable().optional(),
  is_active: z.boolean().optional(),
});

export const roomInput = z.strictObject({
  name: text,
  screen_type: z.enum(['standard', 'imax']).optional(),
  supports_3d: z.boolean().optional(),
  total_rows: positiveInteger.max(MAX_ROOM_ROWS),
  total_columns: positiveInteger.max(MAX_ROOM_COLUMNS),
  is_active: z.boolean().optional(),
});

const seatFields = z.strictObject({
  row_label: z.string().trim().regex(/^[A-Z]{1,7}$/),
  column_number: positiveInteger.max(pgIntegerMax - 1),
  seat_type: z.enum(['standard', 'vip', 'couple']).optional(),
  span: z.union([z.literal(1), z.literal(2)]).optional(),
  is_active: z.boolean().optional(),
});

function nonEmpty(value) {
  return Object.keys(value).length > 0;
}

export const cinemaPatch = cinemaInput.partial().refine(nonEmpty);
export const roomPatch = roomInput.partial().refine(nonEmpty);
export const seatInput = seatFields;
export const seatPatch = seatFields.partial().refine(nonEmpty);
export const seatBatch = z.strictObject({
  seats: z.array(z.union([
    seatFields,
    seatFields.partial().extend({ id: positiveInteger })
      .refine((value) => Object.keys(value).length > 1),
  ])).min(1),
}).refine(({ seats }) => {
  const ids = seats.flatMap(({ id }) => id === undefined ? [] : [id]);
  return new Set(ids).size === ids.length;
}, { path: ['seats'], message: 'Seat IDs must be unique' });

export const cinemaOutput = cinemaInput.extend({
  id: positiveInteger,
  name: z.string(),
  slug: z.string(),
  city: z.string(),
  address: z.string(),
  phone: z.string().nullable(),
  is_active: z.boolean(),
  created_at: timestamp,
  updated_at: timestamp,
}).meta({ id: 'Cinema' });

export const roomOutput = roomInput.extend({
  id: positiveInteger,
  cinema_id: positiveInteger,
  name: z.string(),
  screen_type: z.enum(['standard', 'imax']),
  supports_3d: z.boolean(),
  // Rooms saved before the size cap must still be readable.
  total_rows: positiveInteger,
  total_columns: positiveInteger,
  is_active: z.boolean(),
  created_at: timestamp,
  updated_at: timestamp,
}).meta({ id: 'CinemaRoom' });

export const seatOutput = seatFields.extend({
  id: positiveInteger,
  room_id: positiveInteger,
  row_label: z.string(),
  seat_type: z.enum(['standard', 'vip', 'couple']),
  span: z.union([z.literal(1), z.literal(2)]),
  is_active: z.boolean(),
}).meta({ id: 'RoomSeat' });
