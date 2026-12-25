import { Router } from 'express';
import { z } from 'zod';
import { notificationTypes } from '../templates/index.js';
import { IdempotencyConflictError } from '../services/emailService.js';

const sendEmailSchema = z.object({
  type: z.enum(notificationTypes),
  to: z.email().max(254),
  referenceId: z.number().int().positive().optional(),
  idempotencyKey: z.string().min(8).max(200),
  data: z.record(z.string(), z.unknown()),
});

const toResponse = (n) => ({
  id: n.id,
  type: n.type,
  status: n.status,
  attempts: n.attempts,
  sentAt: n.sent_at,
  createdAt: n.created_at,
});

function validationError(res, error) {
  return res.status(400).json({
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Invalid request body',
      details: error.issues.map(({ path, message }) => ({ path: path.join('.'), message })),
    },
  });
}

export function createEmailsRouter({ emailService }) {
  const router = Router();

  /**
   * POST /api/notifications/emails
   * 201 sent, 200 already sent, 202 being sent by another request (same idempotency key), 400 invalid body/data,
   * 409 key reused for another email, 502 SMTP failure (safe to retry with the same key).
   */
  router.post('/', async (req, res) => {
    const body = sendEmailSchema.safeParse(req.body);
    if (!body.success) return validationError(res, body.error);

    try {
      const result = await emailService.send(body.data);
      if (result.deliveryError) {
        return res.status(502).json({
          error: { code: 'DELIVERY_FAILED', message: 'Email could not be delivered, retry later' },
          notification: toResponse(result.notification),
        });
      }
      // 202: another request is sending this email right now, so it is not delivered yet.
      const inProgress = result.duplicate && result.notification.status !== 'sent';
      return res.status(inProgress ? 202 : result.duplicate ? 200 : 201).json(toResponse(result.notification));
    } catch (error) {
      if (error instanceof z.ZodError) {
        error.issues.forEach((issue) => issue.path.unshift('data'));
        return validationError(res, error);
      }
      if (error instanceof IdempotencyConflictError) {
        return res.status(409).json({ error: { code: 'IDEMPOTENCY_CONFLICT', message: error.message } });
      }
      throw error;
    }
  });

  return router;
}
