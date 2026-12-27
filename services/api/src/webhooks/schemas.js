import { z } from 'zod';

const PG_INT4_MAX = 2_147_483_647;
const positiveId = z.number().int().min(1).max(PG_INT4_MAX);

export const paymentWebhookBody = z
  .object({
    event_id: z.string().trim().min(1).max(200),
    type: z.enum(['payment.succeeded', 'payment.failed']),
    transaction_id: positiveId,
    booking_id: positiveId,
    amount: z.number().int().positive().max(PG_INT4_MAX),
    status: z.enum(['succeeded', 'failed']),
    paid_at: z.string().nullable().optional(),
  })
  .meta({ id: 'PaymentWebhookPayload' });

export const paymentWebhookResponse = z
  .object({
    received: z.literal(true),
    duplicate: z.boolean(),
    outcome: z.enum(['applied', 'ignored']),
    booking_id: positiveId,
    booking_status: z.enum(['pending', 'confirmed', 'cancelled', 'expired']).optional(),
    tickets_created: z.number().int().nonnegative().optional(),
    email_sent: z.boolean().optional(),
    reason: z.string().optional(),
  })
  .meta({ id: 'PaymentWebhookResponse' });
