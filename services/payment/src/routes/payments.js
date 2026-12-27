import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireInternalApiKey } from '../middlewares/internalAuth.js';
import { deliverWebhookWithRetry, retryPendingWebhooks } from '../services/webhookService.js';

const PG_INT4_MAX = 2_147_483_647;

const STATUS_LABELS = {
  pending: 'Đang chờ thanh toán',
  succeeded: 'Thanh toán thành công',
  failed: 'Thanh toán thất bại',
  expired: 'Đã hết hạn',
};

function buildSafeHttpUrlSchema(allowedReturnOrigins = []) {
  const allowedSet = new Set(
    (Array.isArray(allowedReturnOrigins) ? allowedReturnOrigins : [])
      .map((origin) => String(origin).trim())
      .filter(Boolean),
  );

  return z.string().refine(
    (value) => {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return false;
        }
        if (allowedSet.size > 0 && !allowedSet.has(parsed.origin)) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    },
    allowedSet.size > 0
      ? 'URL must use http/https and match an allowed return origin'
      : 'Only valid http and https URLs are allowed',
  );
}

const completePaymentSchema = z.object({
  outcome: z.enum(['succeeded', 'failed']),
});

const expiresAtSchema = z
  .string()
  .trim()
  .refine(
    (value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && !Number.isNaN(Date.parse(value)),
    'expiresAt must be a valid ISO-8601 datetime with timezone',
  );

function createCheckoutToken(transaction, secret) {
  return crypto
    .createHmac('sha256', String(secret))
    .update(`${transaction.id}:${transaction.idempotency_key}`)
    .digest('base64url');
}

function verifyCheckoutToken(providedToken, transaction, secret) {
  if (typeof providedToken !== 'string' || providedToken.length === 0) {
    return false;
  }
  const expected = createCheckoutToken(transaction, secret);
  const a = Buffer.from(providedToken, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const retryWebhooksSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

function parseTransactionId(rawId) {
  if (!/^\d+$/.test(String(rawId))) {
    return null;
  }
  const parsed = Number(rawId);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= PG_INT4_MAX ? parsed : null;
}

function formatVnd(amount) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildReturnUrlWithStatus(transaction) {
  const redirectTarget = new URL(transaction.return_url);
  redirectTarget.searchParams.set('transactionId', String(transaction.id));
  redirectTarget.searchParams.set('status', transaction.status);
  return redirectTarget.toString();
}

function isLocallyExpired(transaction, expiryMinutes) {
  if (!transaction || transaction.status !== 'pending') {
    return false;
  }
  if (transaction.expires_at) {
    const expiresAtMs = Date.parse(transaction.expires_at);
    return Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now();
  }
  if (transaction.created_at) {
    const createdAtMs = Date.parse(transaction.created_at);
    return Number.isFinite(createdAtMs) && createdAtMs + expiryMinutes * 60_000 <= Date.now();
  }
  return false;
}

const STATUS_STYLES = {
  pending: { bg: '#fef3c7', fg: '#92400e', border: '#fcd34d' },
  succeeded: { bg: '#dcfce7', fg: '#166534', border: '#86efac' },
  failed: { bg: '#fee2e2', fg: '#991b1b', border: '#fca5a5' },
  expired: { bg: '#eceef6', fg: '#475569', border: '#cbd5e1' },
};

function renderMockCheckoutHtml(transaction, { token = null } = {}) {
  const safeId = escapeHtml(transaction.id);
  const safeBookingId = escapeHtml(transaction.booking_id);
  const safeAmount = escapeHtml(formatVnd(transaction.amount));
  const safeStatusLabel = escapeHtml(STATUS_LABELS[transaction.status] ?? transaction.status);
  const statusStyle = STATUS_STYLES[transaction.status] ?? STATUS_STYLES.expired;
  const tokenInput = token ? `<input type="hidden" name="token" value="${escapeHtml(token)}" />` : '';

  let actions;
  if (transaction.status === 'pending') {
    actions = `
      <form class="actions" method="POST" action="/payments/${safeId}/complete">
        ${tokenInput}
        <button class="btn btn-primary" type="submit" name="outcome" value="succeeded">
          Xác nhận thanh toán thành công
        </button>
        <button class="btn btn-danger" type="submit" name="outcome" value="failed">
          Mô phỏng thanh toán thất bại
        </button>
      </form>
      <p class="hint">Chọn một kết quả để hoàn tất giao dịch giả lập và quay về trang đặt vé.</p>`;
  } else {
    const isSuccess = transaction.status === 'succeeded';
    const resultClass = isSuccess ? 'result-box result-success' : 'result-box result-neutral';
    let returnLink = '';
    try {
      const safeReturnHref = escapeHtml(buildReturnUrlWithStatus(transaction));
      returnLink = `<a class="btn btn-primary" href="${safeReturnHref}">Quay lại trang đặt vé</a>`;
    } catch {
      returnLink = '';
    }
    const resultText =
      transaction.status === 'expired'
        ? 'Giao dịch đã hết hạn thanh toán. Ghế đã được giải phóng.'
        : `Giao dịch đã hoàn tất với trạng thái: <strong>${safeStatusLabel}</strong>.`;
    actions = `
      <div class="${resultClass}">
        <p class="result-text">${resultText}</p>
        ${returnLink ? `<div class="actions">${returnLink}</div>` : ''}
      </div>`;
  }

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Cổng thanh toán giả lập - #${safeId}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: #20243d;
      background:
        radial-gradient(900px 420px at 50% -10%, rgba(89, 64, 181, 0.14), transparent 70%),
        #f6f7fc;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
      line-height: 1.5;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border: 1px solid #d7dbe8;
      border-radius: 16px;
      box-shadow: 0 16px 40px -18px rgba(32, 36, 61, 0.18);
      overflow: hidden;
    }
    .card-header {
      padding: 22px 24px 18px;
      border-bottom: 1px solid #eceef6;
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #eae5fa;
      color: #5940b5;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .subtitle {
      margin: 2px 0 0;
      font-size: 0.8rem;
      color: #596078;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      white-space: nowrap;
      background: ${statusStyle.bg};
      color: ${statusStyle.fg};
      border: 1px solid ${statusStyle.border};
    }
    .card-body {
      padding: 22px 24px 24px;
    }
    .amount-box {
      background: #f6f7fc;
      border: 1px solid #e4e7f2;
      border-radius: 12px;
      padding: 16px;
      text-align: center;
      margin-bottom: 18px;
    }
    .amount-label {
      font-size: 0.78rem;
      color: #596078;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      font-weight: 600;
    }
    .amount-value {
      margin-top: 4px;
      font-size: 1.85rem;
      font-weight: 800;
      color: #5940b5;
      letter-spacing: -0.02em;
    }
    .details {
      margin: 0 0 20px;
      padding: 0;
      list-style: none;
    }
    .details li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 0;
      border-bottom: 1px dashed #e5e8f2;
      font-size: 0.92rem;
    }
    .details li:last-child { border-bottom: 0; }
    .details .label { color: #596078; }
    .details .value { font-weight: 600; color: #20243d; }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      padding: 12px 16px;
      border-radius: 10px;
      font-size: 0.94rem;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      border: 1px solid transparent;
      transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.08s ease;
    }
    .btn:active { transform: translateY(1px); }
    .btn:focus-visible { outline: 2px solid #5940b5; outline-offset: 2px; }
    .btn-primary {
      background: #5940b5;
      color: #ffffff;
    }
    .btn-primary:hover { background: #4a349c; }
    .btn-danger {
      background: #ffffff;
      color: #b91c1c;
      border-color: #fecaca;
    }
    .btn-danger:hover {
      background: #fef2f2;
      border-color: #fca5a5;
    }
    .hint {
      margin: 12px 0 0;
      font-size: 0.8rem;
      color: #596078;
      text-align: center;
    }
    .result-box {
      border-radius: 12px;
      padding: 14px 16px;
      border: 1px solid #e4e7f2;
      background: #f8f9fc;
    }
    .result-success {
      background: #f0fdf4;
      border-color: #bbf7d0;
    }
    .result-text {
      margin: 0 0 12px;
      font-size: 0.92rem;
      text-align: center;
    }
  </style>
</head>
<body>
  <main class="card">
    <header class="card-header">
      <div class="brand">
        <div class="brand-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="5" width="20" height="14" rx="2"></rect>
            <line x1="2" y1="10" x2="22" y2="10"></line>
          </svg>
        </div>
        <div>
          <h1 class="title">Cổng thanh toán giả lập</h1>
          <p class="subtitle">Cinema Ticket Booking System</p>
        </div>
      </div>
      <span class="badge">${safeStatusLabel}</span>
    </header>
    <section class="card-body">
      <div class="amount-box">
        <div class="amount-label">Số tiền thanh toán</div>
        <div class="amount-value">${safeAmount}</div>
      </div>
      <ul class="details">
        <li>
          <span class="label">Mã giao dịch</span>
          <span class="value">#${safeId}</span>
        </li>
        <li>
          <span class="label">Mã đơn đặt vé</span>
          <span class="value">#${safeBookingId}</span>
        </li>
        <li>
          <span class="label">Trạng thái hiện tại</span>
          <span class="value">${safeStatusLabel}</span>
        </li>
      </ul>
      ${actions}
    </section>
  </main>
</body>
</html>`;
}

function sendValidationError(res, zodError) {
  return res.status(400).json({
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Invalid request payload',
      details: zodError.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    },
  });
}

async function dispatchOutcomeWebhook({
  store,
  delivery,
  alreadyProcessed = false,
  webhookUrl,
  webhookSecret,
  requestId,
  maxAttempts,
  maxTotalAttempts,
  retryDelaysMs,
  baseNextRetryDelayMs,
  fetchFn,
  logger,
}) {
  if (!delivery) {
    return null;
  }

  if (alreadyProcessed || delivery.delivered_at) {
    return {
      alreadyProcessed: true,
      delivered: Boolean(delivery.delivered_at),
      deliveryId: delivery.id,
      eventId: delivery.event_id,
      attempts: delivery.attempts,
    };
  }

  return deliverWebhookWithRetry({
    store,
    delivery,
    targetUrl: webhookUrl,
    webhookSecret,
    requestId,
    maxAttempts,
    maxTotalAttempts,
    retryDelaysMs,
    baseNextRetryDelayMs,
    fetchFn,
    logger,
  });
}

function sanitizePublicWebhookDelivery(webhookDelivery, fallbackEventId = null) {
  if (!webhookDelivery) {
    return null;
  }
  return {
    delivered: Boolean(webhookDelivery.delivered),
    eventId: webhookDelivery.eventId ?? fallbackEventId,
    ...(webhookDelivery.alreadyProcessed ? { alreadyProcessed: true } : {}),
  };
}

/**
 * Payment routes matching the cinema_payment ERD:
 * internal transaction creation/webhook-retry and public mock checkout.
 */
export function createPaymentsRouter({
  store,
  webhookUrl,
  webhookSecret,
  internalApiKeyHash,
  publicBaseUrl = 'http://localhost:3001',
  allowedReturnOrigins = ['http://localhost:5173'],
  checkoutTokenSecret = null,
  webhookMaxAttempts = 3,
  webhookMaxTotalAttempts = 8,
  webhookRetryDelaysMs,
  webhookBaseNextRetryDelayMs,
  paymentExpiryMinutes = 10,
  fetchFn,
}) {
  const router = Router();
  const internalAuth = requireInternalApiKey(internalApiKeyHash);
  const safeHttpUrl = buildSafeHttpUrlSchema(allowedReturnOrigins);
  const createPaymentSchema = z.object({
    bookingId: z.number().int().positive().max(PG_INT4_MAX),
    amount: z.number().int().positive().max(PG_INT4_MAX),
    idempotencyKey: z.string().trim().min(4).max(128),
    returnUrl: safeHttpUrl,
    expiresAt: expiresAtSchema.optional(),
  });
  const refundSchema = z.object({
    transactionId: z.number().int().positive().max(PG_INT4_MAX),
    bookingId: z.number().int().positive().max(PG_INT4_MAX),
    refundAmount: z.number().int().positive().max(PG_INT4_MAX),
  }).strict();

  function requireStore(res) {
    if (!store) {
      res.status(503).json({
        error: {
          code: 'PAYMENT_STORE_UNAVAILABLE',
          message: 'Payment database store is not configured',
        },
      });
      return false;
    }
    return true;
  }

  function requireTransactionId(req, res) {
    const id = parseTransactionId(req.params.id);
    if (id === null) {
      res.status(400).json({
        error: {
          code: 'INVALID_TRANSACTION_ID',
          message: 'Transaction id must be a positive integer',
        },
      });
      return null;
    }
    return id;
  }

  router.post('/', internalAuth, async (req, res, next) => {
    if (!requireStore(res)) return;
    try {
      const bodyIdempotencyKey = req.body?.idempotencyKey;
      const headerIdempotencyKey = req.get('idempotency-key');
      if (
        typeof bodyIdempotencyKey === 'string' &&
        typeof headerIdempotencyKey === 'string' &&
        bodyIdempotencyKey.trim() !== headerIdempotencyKey.trim()
      ) {
        return res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Conflicting idempotencyKey between body and Idempotency-Key header',
          },
        });
      }

      const candidatePayload = {
        ...req.body,
        idempotencyKey: bodyIdempotencyKey ?? headerIdempotencyKey,
      };
      const parsed = createPaymentSchema.safeParse(candidatePayload);
      if (!parsed.success) {
        return sendValidationError(res, parsed.error);
      }

      const result = await store.createTransaction(parsed.data);
      if (result.conflict) {
        return res.status(409).json({
          error: {
            code: 'IDEMPOTENCY_KEY_CONFLICT',
            message: 'Idempotency key already used with different transaction parameters',
          },
        });
      }

      const baseUrl = publicBaseUrl.replace(/\/+$/, '');
      const token = checkoutTokenSecret ? createCheckoutToken(result.transaction, checkoutTokenSecret) : null;
      const checkoutUrl = token
        ? `${baseUrl}/payments/${result.transaction.id}?token=${encodeURIComponent(token)}`
        : `${baseUrl}/payments/${result.transaction.id}`;
      return res.status(result.created ? 201 : 200).json({
        transaction: result.transaction,
        checkoutUrl,
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/refunds', internalAuth, async (req, res, next) => {
    if (!requireStore(res)) return;
    const parsed = refundSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    try {
      const result = await store.refundTransaction(parsed.data);
      if (!result) return res.status(404).json({ error: { code: 'TRANSACTION_NOT_FOUND', message: 'Payment transaction not found' } });
      if (result.conflict) return res.status(409).json({ error: { code: 'REFUND_CONFLICT', message: 'Payment transaction cannot be refunded with this amount' } });
      return res.status(result.alreadyRefunded ? 200 : 201).json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/webhooks/retry', internalAuth, async (req, res, next) => {
    if (!requireStore(res)) return;
    if (!webhookSecret) {
      return res.status(503).json({
        error: {
          code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
          message: 'Webhook HMAC secret is not configured',
        },
      });
    }
    try {
      const parsed = retryWebhooksSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return sendValidationError(res, parsed.error);
      }

      const results = await retryPendingWebhooks({
        store,
        targetUrl: webhookUrl,
        webhookSecret,
        requestId: req.id,
        limit: parsed.data.limit,
        maxAttempts: webhookMaxAttempts,
        maxTotalAttempts: webhookMaxTotalAttempts,
        retryDelaysMs: webhookRetryDelaysMs,
        baseNextRetryDelayMs: webhookBaseNextRetryDelayMs,
        fetchFn,
        logger: req.log,
      });

      return res.status(200).json({
        retriedCount: results.length,
        results,
      });
    } catch (error) {
      return next(error);
    }
  });

  async function resolveExpiredIfPending(transaction) {
    if (!transaction || transaction.status !== 'pending') {
      return transaction;
    }
    if (typeof store.expireTransactionIfDue === 'function') {
      return (
        (await store.expireTransactionIfDue(transaction.id, {
          expiryMinutes: paymentExpiryMinutes,
        })) ?? transaction
      );
    }
    if (isLocallyExpired(transaction, paymentExpiryMinutes)) {
      return { ...transaction, status: 'expired' };
    }
    return transaction;
  }

  router.get('/:id', async (req, res, next) => {
    const wantsHtml = req.accepts(['json', 'html']) === 'html';
    if (!wantsHtml) {
      return internalAuth(req, res, async () => {
        if (!requireStore(res)) return;
        const transactionId = requireTransactionId(req, res);
        if (transactionId === null) return;

        try {
          const transaction = await store.getTransactionById(transactionId);
          if (!transaction) {
            return res.status(404).json({
              error: {
                code: 'TRANSACTION_NOT_FOUND',
                message: 'Payment transaction not found',
              },
            });
          }
          const resolvedTransaction = await resolveExpiredIfPending(transaction);
          return res.status(200).json({ transaction: resolvedTransaction });
        } catch (error) {
          return next(error);
        }
      });
    }

    if (!requireStore(res)) return;
    const transactionId = requireTransactionId(req, res);
    if (transactionId === null) return;

    try {
      const transaction = await store.getTransactionById(transactionId);
      if (!transaction) {
        return res.status(404).json({
          error: {
            code: 'TRANSACTION_NOT_FOUND',
            message: 'Payment transaction not found',
          },
        });
      }

      if (checkoutTokenSecret && !verifyCheckoutToken(req.query.token, transaction, checkoutTokenSecret)) {
        return res.status(403).json({
          error: {
            code: 'INVALID_CHECKOUT_TOKEN',
            message: 'Invalid or missing checkout token',
          },
        });
      }

      const resolvedTransaction = await resolveExpiredIfPending(transaction);

      const token = checkoutTokenSecret ? createCheckoutToken(resolvedTransaction, checkoutTokenSecret) : null;
      return res.status(200).type('html').send(renderMockCheckoutHtml(resolvedTransaction, { token }));
    } catch (error) {
      return next(error);
    }
  });

  router.post('/:id/complete', async (req, res, next) => {
    if (!requireStore(res)) return;
    const transactionId = requireTransactionId(req, res);
    if (transactionId === null) return;

    try {
      const parsed = completePaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendValidationError(res, parsed.error);
      }

      const existingTransaction = await store.getTransactionById(transactionId);
      if (!existingTransaction) {
        return res.status(404).json({
          error: {
            code: 'TRANSACTION_NOT_FOUND',
            message: 'Payment transaction not found',
          },
        });
      }

      const providedToken = req.body?.token ?? req.query?.token;
      if (checkoutTokenSecret && !verifyCheckoutToken(providedToken, existingTransaction, checkoutTokenSecret)) {
        return res.status(403).json({
          error: {
            code: 'INVALID_CHECKOUT_TOKEN',
            message: 'Invalid or missing checkout token',
          },
        });
      }

      const isFormRequest = req.is('application/x-www-form-urlencoded');
      const result =
        typeof store.expireTransactionIfDue !== 'function' && isLocallyExpired(existingTransaction, paymentExpiryMinutes)
          ? { transaction: { ...existingTransaction, status: 'expired' }, conflict: true, expired: true }
          : await store.recordPaymentOutcome({
              transactionId,
              outcome: parsed.data.outcome,
              expiryMinutes: paymentExpiryMinutes,
            });

      if (!result) {
        return res.status(404).json({
          error: {
            code: 'TRANSACTION_NOT_FOUND',
            message: 'Payment transaction not found',
          },
        });
      }

      if (result.conflict) {
        const isExpiredConflict = Boolean(result.expired || result.transaction.status === 'expired');
        if (isFormRequest) {
          if (isExpiredConflict) {
            return res.redirect(303, buildReturnUrlWithStatus(result.transaction));
          }
          const fallbackUrl = providedToken
            ? `/payments/${transactionId}?token=${encodeURIComponent(String(providedToken))}`
            : `/payments/${transactionId}`;
          return res.redirect(303, fallbackUrl);
        }
        return res.status(409).json({
          error: {
            code: isExpiredConflict ? 'TRANSACTION_EXPIRED' : 'TRANSACTION_ALREADY_FINALIZED',
            message: isExpiredConflict
              ? 'Payment transaction has expired'
              : `Transaction is already ${result.transaction.status}`,
          },
        });
      }

      let webhookDelivery = null;
      try {
        webhookDelivery = await dispatchOutcomeWebhook({
          store,
          delivery: result.delivery,
          alreadyProcessed: result.alreadyProcessed,
          webhookUrl,
          webhookSecret,
          requestId: req.id,
          maxAttempts: webhookMaxAttempts,
          maxTotalAttempts: webhookMaxTotalAttempts,
          retryDelaysMs: webhookRetryDelaysMs,
          baseNextRetryDelayMs: webhookBaseNextRetryDelayMs,
          fetchFn,
          logger: req.log,
        });
      } catch (webhookError) {
        req.log?.error?.({ err: webhookError, transactionId }, 'Failed to dispatch outcome webhook');
        webhookDelivery = {
          delivered: false,
          eventId: result.delivery?.event_id ?? null,
        };
      }

      if (isFormRequest) {
        return res.redirect(303, buildReturnUrlWithStatus(result.transaction));
      }

      return res.status(200).json({
        transaction: result.transaction,
        webhookDelivery: sanitizePublicWebhookDelivery(webhookDelivery, result.delivery?.event_id ?? null),
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
