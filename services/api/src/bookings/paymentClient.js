import { getPaymentConfig } from '../config/env.js';
import { HttpError } from '../errors/httpError.js';

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * HTTP client for server-to-server transaction creation against services/payment.
 * Never logs or forwards internal secrets in client-facing errors.
 */
export function createPaymentClient({ config, request = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return {
    async createPayment({ bookingId, amount, idempotencyKey, returnUrl, expiresAt, requestId } = {}) {
      let resolvedConfig;
      try {
        resolvedConfig = config ?? getPaymentConfig();
      } catch {
        throw new HttpError(503, 'Payment service is not configured', {
          code: 'PAYMENT_SERVICE_UNAVAILABLE',
        });
      }

      const baseUrl = String(resolvedConfig.url || '').replace(/\/+$/, '');
      if (!baseUrl || !resolvedConfig.apiKey) {
        throw new HttpError(503, 'Payment service is not configured', {
          code: 'PAYMENT_SERVICE_UNAVAILABLE',
        });
      }

      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-key': resolvedConfig.apiKey,
      };
      if (requestId) {
        headers['x-request-id'] = requestId;
      }

      let response;
      try {
        response = await request(`${baseUrl}/payments`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            bookingId,
            amount,
            idempotencyKey,
            returnUrl,
            ...(expiresAt ? { expiresAt } : {}),
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new HttpError(503, 'Payment service is unavailable', {
          code: 'PAYMENT_SERVICE_UNAVAILABLE',
        });
      }

      if (!response.ok) {
        await response.body?.cancel?.().catch(() => {});
        throw new HttpError(502, 'Payment service rejected transaction', {
          code: 'PAYMENT_SERVICE_ERROR',
        });
      }

      let data;
      try {
        data = await response.json();
      } catch {
        throw new HttpError(502, 'Invalid response from payment service', {
          code: 'PAYMENT_SERVICE_ERROR',
        });
      }

      if (!data?.transaction?.id || typeof data.checkoutUrl !== 'string' || !data.checkoutUrl) {
        throw new HttpError(502, 'Invalid response from payment service', {
          code: 'PAYMENT_SERVICE_ERROR',
        });
      }

      return {
        transaction: data.transaction,
        checkoutUrl: data.checkoutUrl,
      };
    },
  };
}
