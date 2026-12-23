import { z } from 'zod';
export const MAX_SEATS_PER_HOLD = 8;
const idParam = z.strictObject({ id: z.coerce.number().int().positive() });

export const showtimeParams = idParam;
export const holdParams = idParam;

export const holdBody = z.strictObject({
  seat_ids: z.array(z.number().int().positive()).min(1).max(MAX_SEATS_PER_HOLD)
    .refine((ids) => new Set(ids).size === ids.length, 'seat_ids must not contain duplicates'),
});