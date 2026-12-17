import { Router } from 'express';
import { z } from 'zod';
import { requireInternalApiKey } from '../middlewares/internalAuth.js';

const safeHttpUrl = z
  .string()
  .url()
  .refine((value) => {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  }, 'Only http and https URLs are allowed');

const createPaymentSchema = z.object({
  bookingId: z.coerce.number().int().positive(),
  amount: z.coerce.number().int().positive(),
  idempotencyKey: z.string().trim().min(4).max(128),
  returnUrl: safeHttpUrl,
});

const completePaymentSchema = z.object({
  outcome: z.enum(['succeeded', 'failed']),
});

function parseTransactionId(rawId) {
  if (!/^\d+$/.test(String(rawId))) {
    return null;
  }
  const parsed = Number(rawId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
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

function renderMockCheckoutHtml(transaction) {
  const safeId = escapeHtml(transaction.id);
  const safeBookingId = escapeHtml(transaction.booking_id);
  const safeAmount = escapeHtml(formatVnd(transaction.amount));
  const safeStatus = escapeHtml(transaction.status);

  const actions =
    transaction.status === 'pending'
      ? `
      <form method="POST" action="/payments/${safeId}/complete">
        <button type="submit" name="outcome" value="succeeded">Xác nhận thanh toán thành công</button>
        <button type="submit" name="outcome" value="failed">Mô phỏng thanh toán thất bại</button>
      </form>`
      : `<p>Giao dịch đã ở trạng thái: <strong>${safeStatus}</strong>.</p>`;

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
    <p>Trạng thái hiện tại: <strong>${safeStatus}</strong></p>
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
}) {
  const router = Router();
  const internalAuth = requireInternalApiKey(internalApiKeyHash);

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
      const parsed = createPaymentSchema.safeParse(req.body);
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
      return res.status(result.created ? 201 : 200).json({
        transaction: result.transaction,
        checkoutUrl: `${baseUrl}/payments/${result.transaction.id}`,
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/:id', async (req, res, next) => {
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

      if (req.accepts(['json', 'html']) === 'html') {
        return res.status(200).type('html').send(renderMockCheckoutHtml(transaction));
      }

      return res.status(200).json({ transaction });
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

      if (result.conflict) {
        return res.status(409).json({
          error: {
            code: 'TRANSACTION_ALREADY_FINALIZED',
            message: `Transaction is already ${result.transaction.status}`,
          },
        });
      }

      if (req.is('application/x-www-form-urlencoded')) {
        const redirectTarget = new URL(result.transaction.return_url);
        redirectTarget.searchParams.set('transactionId', String(result.transaction.id));
        redirectTarget.searchParams.set('status', result.transaction.status);
        return res.redirect(303, redirectTarget.toString());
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
