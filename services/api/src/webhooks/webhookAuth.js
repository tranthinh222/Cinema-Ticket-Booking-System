import { DEFAULT_WEBHOOK_TOLERANCE_SECONDS, verifyWebhookSignature } from '@cinema/shared/security';
import { getWebhookConfig } from '../config/env.js';
import { HttpError } from '../errors/httpError.js';

/**
 * Verifies incoming payment webhooks using HMAC-SHA256 and a replay time window
 * (default 5 minutes / 300 seconds) over the raw request body.
 */
export function createWebhookVerifier({ config, nowSeconds } = {}) {
  return function verifyPaymentWebhook(req, _res, next) {
    let resolvedConfig;
    try {
      resolvedConfig = config ?? getWebhookConfig();
    } catch {
      throw new HttpError(503, 'Webhook verification is not configured', {
        code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
      });
    }

    const secret = resolvedConfig?.secret;
    if (typeof secret !== 'string' || !secret) {
      throw new HttpError(503, 'Webhook verification is not configured', {
        code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
      });
    }

    const toleranceSeconds = resolvedConfig.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS;
    const signature = req.get('x-webhook-signature');
    const timestamp = req.get('x-webhook-timestamp');
    const eventId = req.get('x-webhook-id');
    const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body ?? {});

    const result = verifyWebhookSignature({
      secret,
      signature,
      timestamp,
      eventId,
      body: rawBody,
      toleranceSeconds,
      ...(typeof nowSeconds === 'function' ? { nowSeconds: nowSeconds() } : {}),
    });

    if (!result.valid) {
      if (result.reason === 'TIMESTAMP_OUT_OF_RANGE') {
        throw new HttpError(401, 'Webhook timestamp outside allowed window', {
          code: 'WEBHOOK_TIMESTAMP_OUT_OF_RANGE',
        });
      }
      throw new HttpError(401, 'Invalid webhook signature', {
        code: 'INVALID_WEBHOOK_SIGNATURE',
      });
    }

    req.webhook = {
      eventId: String(eventId).trim(),
      timestamp: Number(timestamp),
    };
    next();
  };
}
