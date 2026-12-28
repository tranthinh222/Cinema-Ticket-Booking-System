import { getPaymentConfig } from '../config/env.js';
import { HttpError } from '../errors/httpError.js';

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * HTTP client for server-to-server transaction creation against services/payment.
 * Never logs or forwards internal secrets in client-facing errors.
 */
export function createPaymentClient({ config, request = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return {
    async refundPayment({ transactionId, bookingId, refundAmount, requestId } = {}) {
      let settings;
      try { settings = config ?? getPaymentConfig(); }
      catch { throw new HttpError(503, 'Dịch vụ thanh toán chưa sẵn sàng.', { code: 'PAYMENT_SERVICE_UNAVAILABLE' }); }
      if (!settings?.url || !settings?.apiKey) throw new HttpError(503, 'Dịch vụ thanh toán chưa sẵn sàng.', { code: 'PAYMENT_SERVICE_UNAVAILABLE' });
      let response;
      try {
        response = await request(`${String(settings.url).replace(/\/+$/, '')}/payments/refunds`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-api-key': settings.apiKey, ...(requestId ? { 'x-request-id': requestId } : {}) },
          body: JSON.stringify({ transactionId, bookingId, refundAmount }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new HttpError(503, 'Dịch vụ thanh toán chưa sẵn sàng.', { code: 'PAYMENT_SERVICE_UNAVAILABLE' });
      }
      if (response.status === 501) {
        let errorCode;
        try { errorCode = (await response.json())?.error?.code; }
        catch { /* Keep an invalid upstream response private. */ }
        if (errorCode === 'REFUND_UNAVAILABLE') {
          throw new HttpError(409, 'Chưa hỗ trợ hoàn tiền tự động cho phương thức thanh toán này. Vé chưa bị hủy; vui lòng liên hệ rạp để được hỗ trợ.', { code: 'REFUND_UNAVAILABLE' });
        }
      }
      if (!response.ok) {
        await response.body?.cancel?.().catch(() => {});
        throw new HttpError(502, 'Chưa thể hoàn tiền. Vui lòng thử lại.', { code: 'PAYMENT_REFUND_ERROR' });
      }
      let result;
      try { result = await response.json(); }
      catch { throw new HttpError(502, 'Phản hồi hoàn tiền không hợp lệ.', { code: 'PAYMENT_REFUND_ERROR' }); }
      if (result?.transaction?.id !== transactionId || result.transaction.refund_amount !== refundAmount || !result.transaction.refunded_at) {
        throw new HttpError(502, 'Phản hồi hoàn tiền không hợp lệ.', { code: 'PAYMENT_REFUND_ERROR' });
      }
      return result.transaction;
    },
    async createPayment({ bookingId, bookingCode, amount, idempotencyKey, returnUrl, expiresAt, requestId } = {}) {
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
            ...(bookingCode ? { bookingCode } : {}),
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
