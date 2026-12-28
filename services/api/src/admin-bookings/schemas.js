import { z } from 'zod';
import { paginationQuerySchema } from '../middlewares/paginate.js';

const pgIntegerMax = 2_147_483_647;
const id = z.number().int().min(1).max(pgIntegerMax);
const numericParam = z.string().regex(/^\d+$/).transform(Number).pipe(id)
  .meta({ type: 'integer', minimum: 1, maximum: pgIntegerMax });
const status = z.enum(['pending', 'confirmed', 'cancelled', 'expired']);
const amount = z.number().int().nonnegative();
const timestamp = z.iso.datetime();

export const bookingListQuery = paginationQuerySchema.safeExtend({
  code: z.string().trim().min(1).refine(value => !value.includes('\0')).optional(),
  status: status.optional(),
  cinema_id: numericParam.optional(),
}).strict();

export const bookingParams = z.strictObject({ id: numericParam });

export const bookingSummary = z.object({
  id,
  code: z.string(),
  status,
  created_at: timestamp,
  total_amount: amount,
  cinema: z.object({ id, name: z.string() }),
}).meta({ id: 'AdminBookingSummary' });

export const bookingDetail = bookingSummary.extend({
  showtime: z.object({
    id,
    starts_at: timestamp,
    format: z.enum(['2D', '3D', 'IMAX']),
    movie_title: z.string(),
    room_name: z.string(),
  }),
  seats_amount: amount,
  combos_amount: amount,
  seats: z.array(z.object({
    row_label: z.string(),
    column_number: id,
    span: id,
    seat_type: z.enum(['standard', 'vip', 'couple']),
    unit_price: amount,
  })),
  combos: z.array(z.object({
    name: z.string(),
    quantity: id,
    unit_price: amount,
  })),
  confirmed_at: timestamp.nullable(),
  cancelled_at: timestamp.nullable(),
  refund_amount: amount,
  refund_percent: z.union([z.literal(70), z.literal(100)]).nullable(),
  refunded_at: timestamp.nullable(),
}).meta({ id: 'AdminBookingDetail' });
