import { z } from 'zod';

const PG_INT4_MAX = 2_147_483_647;
const positiveId = z.number().int().min(1).max(PG_INT4_MAX);
const nonNegativeInt = z.number().int().min(0);

export const VIETNAM_PHONE_PATTERN = /^(?:\+84[1-9]\d{7,9}|0[1-9]\d{8,9})$/;
export const MAX_COMBO_QUANTITY = 20;

const emailSchema = z.string().trim().toLowerCase().max(255).pipe(z.email());
const phoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s.-]/g, ''))
  .pipe(z.string().regex(VIETNAM_PHONE_PATTERN, 'Invalid Vietnam phone number'))
  .meta({ type: 'string' });

export const createBookingBody = z
  .strictObject({
    hold_id: positiveId,
    hold_token: z.string().trim().min(1).max(256).optional(),
    combos: z
      .array(
        z
          .strictObject({
            combo_id: positiveId,
            quantity: z.number().int().min(1).max(MAX_COMBO_QUANTITY),
          }),
      )
      .max(50)
      .default([]),
    customer: z.strictObject({
      full_name: z.string().trim().min(2).max(120),
      email: emailSchema,
      phone: phoneSchema,
    }),
    return_url: z.url({ protocol: /^https?$/ }).optional(),
  })
  .meta({ id: 'CreateBookingRequest' });

export const bookingRecordResponse = z.object({
  id: positiveId,
  code: z.string(),
  user_id: positiveId.nullable(),
  showtime_id: positiveId,
  hold_id: positiveId,
  customer_name: z.string(),
  customer_email: z.string(),
  customer_phone: z.string(),
  status: z.enum(['pending', 'confirmed', 'cancelled', 'expired']),
  seats_amount: nonNegativeInt,
  combos_amount: nonNegativeInt,
  total_amount: nonNegativeInt,
  payment_transaction_id: positiveId.nullable(),
  payment_amount: nonNegativeInt.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const bookingSeatResponse = z.object({
  booking_id: positiveId,
  showtime_id: positiveId,
  seat_id: positiveId,
  seat_type: z.enum(['standard', 'vip', 'couple']),
  price: nonNegativeInt,
});

export const bookingComboResponse = z.object({
  booking_id: positiveId,
  combo_id: positiveId,
  quantity: positiveId,
  unit_price: nonNegativeInt,
});

export const bookingPaymentResponse = z.object({
  transaction_id: positiveId,
  status: z.enum(['pending', 'succeeded', 'failed', 'expired']),
  amount: positiveId,
  checkout_url: z.url({ protocol: /^https?$/ }),
});

export const createBookingResponse = z
  .object({
    booking: bookingRecordResponse,
    seats: z.array(bookingSeatResponse),
    combos: z.array(bookingComboResponse),
    payment: bookingPaymentResponse,
  })
  .meta({ id: 'CreateBookingResponse' });
