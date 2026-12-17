import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { requireInternalApiKey } from '../middlewares/internalAuth.js';

const PG_INT4_MAX = 2_147_483_647;

const STATUS_LABELS = {
  pending: 'Đang chờ thanh toán',
  succeeded: 'Thanh toán thành công',
  failed: 'Thanh toán thất bại',
  refunded: 'Đã hoàn tiền',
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

function renderMockCheckoutHtml(transaction, { token = null } = {}) {
  const safeId = escapeHtml(transaction.id);
  const safeBookingId = escapeHtml(transaction.booking_id);
  const safeAmount = escapeHtml(formatVnd(transaction.amount));
  const safeStatusLabel = escapeHtml(STATUS_LABELS[transaction.status] ?? transaction.status);
  const tokenInput = token ? `<input type="hidden" name="token" value="${escapeHtml(token)}" />` : '';

  let actions;
  if (transaction.status === 'pending') {
    actions = `
      <form method="POST" action="/payments/${safeId}/complete">
        ${tokenInput}
        <button type="submit" name="outcome" value="succeeded">Xác nhận thanh toán thành công</button>
        <button type="submit" name="outcome" value="failed">Mô phỏng thanh toán thất bại</button>
      </form>`;
  } else {
    let returnLink = '';
    try {
      const safeReturnHref = escapeHtml(buildReturnUrlWithStatus(transaction));
      returnLink = `<p><a href="${safeReturnHref}">Quay lại trang đặt vé</a></p>`;
    } catch {
      returnLink = '';
    }
    actions = `<p>Giao dịch đã hoàn tất với trạng thái: <strong>${safeStatusLabel}</strong>.</p>${returnLink}`;
  }

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Cổng thanh toán giả lập - #${safeId}</title>
</head>
<body>
  <main>
    <h1>Cổng thanh toán giả lập</h1>
    <p>Mã giao dịch: <strong>#${safeId}</strong></p>
    <p>Mã đơn đặt vé: <strong>#${safeBookingId}</strong></p>
    <p>Số tiền: <strong>${safeAmount}</strong></p>
    <p>Trạng thái hiện tại: <strong>${safeStatusLabel}</strong></p>
    ${actions}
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

/**
 * Payment routes for transaction creation (API key + idempotency),
 * mock checkout page, outcome completion, and internal refund.
 */
export function createPaymentsRouter({
  store,
  internalApiKeyHash,
  publicBaseUrl = 'http://localhost:3001',
  allowedReturnOrigins = ['http://localhost:5173'],
  checkoutTokenSecret = null,
}) {
  const router = Router();
  const internalAuth = requireInternalApiKey(internalApiKeyHash);
  const safeHttpUrl = buildSafeHttpUrlSchema(allowedReturnOrigins);
  const createPaymentSchema = z.object({
    bookingId: z.number().int().positive().max(PG_INT4_MAX),
    amount: z.number().int().positive().max(PG_INT4_MAX),
    idempotencyKey: z.string().trim().min(4).max(128),
    returnUrl: safeHttpUrl,
  });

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
          return res.status(200).json({ transaction });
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

      const token = checkoutTokenSecret ? createCheckoutToken(transaction, checkoutTokenSecret) : null;
      return res.status(200).type('html').send(renderMockCheckoutHtml(transaction, { token }));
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

      const result = await store.recordPaymentOutcome({
        transactionId,
        outcome: parsed.data.outcome,
      });

      if (!result) {
        return res.status(404).json({
          error: {
            code: 'TRANSACTION_NOT_FOUND',
            message: 'Payment transaction not found',
          },
        });
      }

      const isFormRequest = req.is('application/x-www-form-urlencoded');
      if (result.conflict) {
        if (isFormRequest) {
          const fallbackUrl = providedToken
            ? `/payments/${transactionId}?token=${encodeURIComponent(String(providedToken))}`
            : `/payments/${transactionId}`;
          return res.redirect(303, fallbackUrl);
        }
        return res.status(409).json({
          error: {
            code: 'TRANSACTION_ALREADY_FINALIZED',
            message: `Transaction is already ${result.transaction.status}`,
          },
        });
      }

      if (isFormRequest) {
        return res.redirect(303, buildReturnUrlWithStatus(result.transaction));
      }

      return res.status(200).json({
        transaction: result.transaction,
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/:id/refund', internalAuth, async (req, res, next) => {
    if (!requireStore(res)) return;
    const transactionId = requireTransactionId(req, res);
    if (transactionId === null) return;

    try {
      const result = await store.recordRefund({ transactionId });
      if (!result) {
        return res.status(404).json({
          error: {
            code: 'TRANSACTION_NOT_FOUND',
            message: 'Payment transaction not found',
          },
        });
      }

      if (result.conflict) {
        return res.status(409).json({
          error: {
            code: 'TRANSACTION_NOT_REFUNDABLE',
            message: `Transaction in status ${result.transaction.status} cannot be refunded`,
          },
        });
      }

      return res.status(200).json({
        transaction: result.transaction,
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
