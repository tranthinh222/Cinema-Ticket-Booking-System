import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { z } from 'zod';
import { requireInternalApiKey } from '../middlewares/internalAuth.js';
import { deliverWebhookWithRetry, retryPendingWebhooks } from '../services/webhookService.js';

const PG_INT4_MAX = 2_147_483_647;
const sepayCheckoutClientPath = fileURLToPath(new URL('../public/sepay-checkout.js', import.meta.url));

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
  pending: { bg: 'rgb(245 158 11 / 0.16)', fg: '#fde68a', border: 'rgb(245 158 11 / 0.38)' },
  succeeded: { bg: 'rgb(16 185 129 / 0.16)', fg: '#a7f3d0', border: 'rgb(16 185 129 / 0.38)' },
  failed: { bg: 'rgb(244 63 94 / 0.16)', fg: '#fecdd3', border: 'rgb(244 63 94 / 0.38)' },
  expired: { bg: 'rgb(148 163 184 / 0.16)', fg: '#cbd5e1', border: 'rgb(148 163 184 / 0.35)' },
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
  <title>StarReel · Cổng thanh toán giả lập - #${safeId}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    :root { color-scheme: dark; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "Geist Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      color: #eeedf7;
      background:
        radial-gradient(70% 55% at 50% 0%, rgb(140 110 255 / 0.32), transparent 75%),
        #1a1734;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
      line-height: 1.5;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #25214a;
      border: 1px solid rgb(255 255 255 / 0.13);
      border-radius: 16px;
      box-shadow: 0 24px 60px -24px rgb(0 0 0 / 0.65);
      overflow: hidden;
    }
    .card-header {
      padding: 22px 24px 18px;
      border-bottom: 1px solid rgb(255 255 255 / 0.11);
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
      background: #3a3070;
      color: #b3a1ff;
      border: 1px solid rgb(255 255 255 / 0.13);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 700;
      letter-spacing: -0.01em;
      color: #eeedf7;
    }
    .subtitle {
      margin: 2px 0 0;
      font-size: 0.8rem;
      color: #b6b3d4;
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
      background: #2e2a56;
      border: 1px solid rgb(255 255 255 / 0.13);
      border-radius: 12px;
      padding: 16px;
      text-align: center;
      margin-bottom: 18px;
    }
    .amount-label {
      font-size: 0.78rem;
      color: #b6b3d4;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      font-weight: 600;
    }
    .amount-value {
      margin-top: 4px;
      font-size: 1.85rem;
      font-weight: 800;
      color: #b3a1ff;
      letter-spacing: -0.02em;
      font-variant-numeric: tabular-nums;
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
      border-bottom: 1px dashed rgb(255 255 255 / 0.12);
      font-size: 0.92rem;
    }
    .details li:last-child { border-bottom: 0; }
    .details .label { color: #b6b3d4; }
    .details .value { font-weight: 600; color: #eeedf7; }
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
      transition: filter 0.15s ease, background-color 0.15s ease, border-color 0.15s ease, transform 0.08s ease;
    }
    .btn:active { transform: translateY(1px); }
    .btn:focus-visible { outline: 2px solid #b3a1ff; outline-offset: 2px; }
    .btn-primary {
      background-image: linear-gradient(120deg, #ff6b9d 0%, #ff9f5a 55%, #ffc35a 100%);
      color: #2a0a1c;
      box-shadow: 0 10px 28px -12px rgb(255 107 157 / 0.7);
    }
    .btn-primary:hover {
      filter: brightness(1.07) saturate(1.05);
      box-shadow: 0 14px 32px -12px rgb(255 140 90 / 0.8);
    }
    .btn-danger {
      background: rgb(255 138 138 / 0.12);
      color: #ff8a8a;
      border-color: rgb(255 138 138 / 0.35);
    }
    .btn-danger:hover {
      background: rgb(255 138 138 / 0.22);
      border-color: rgb(255 138 138 / 0.55);
    }
    .hint {
      margin: 12px 0 0;
      font-size: 0.8rem;
      color: #b6b3d4;
      text-align: center;
    }
    .result-box {
      border-radius: 12px;
      padding: 14px 16px;
      border: 1px solid rgb(255 255 255 / 0.13);
      background: #2e2a56;
    }
    .result-success {
      background: rgb(16 185 129 / 0.14);
      border-color: rgb(16 185 129 / 0.38);
    }
    .result-text {
      margin: 0 0 12px;
      font-size: 0.92rem;
      text-align: center;
      color: #eeedf7;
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
          <p class="subtitle">StarReel · Thanh toán trực tuyến</p>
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

function renderSepayCheckoutHtml(transaction, config, confirmation) {
  const memo = `${config.prefix}${transaction.booking_code}`;
  const receiver = config.vaNumber || config.accountNumber;
  const qrUrl = new URL('https://vietqr.app/img');
  qrUrl.searchParams.set('acc', receiver);
  qrUrl.searchParams.set('bank', config.bankCode);
  qrUrl.searchParams.set('amount', String(transaction.amount));
  qrUrl.searchParams.set('des', memo);
  qrUrl.searchParams.set('template', 'compact');
  const pending = transaction.status === 'pending';
  const awaitingCore = transaction.status === 'succeeded' && confirmation?.verdict !== true;
  const displayStatus = awaitingCore ? 'Đang đối chiếu với đơn đặt vé' : (STATUS_LABELS[transaction.status] || transaction.status);
  const returnLink = escapeHtml(buildReturnUrlWithStatus(transaction));
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>StarReel · Thanh toán chuyển khoản</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;font:16px system-ui,sans-serif;background:#1a1030;color:#f8f5ff}
main{width:min(100%,480px);padding:28px;border:1px solid #68478c;border-radius:20px;background:#291445;box-shadow:0 18px 45px #09001566}
h1{font-size:1.55rem;margin:0 0 8px}p{line-height:1.5;color:#d4c3e8}.qr{display:block;width:min(100%,300px);height:auto;margin:20px auto;border-radius:12px;background:white}.qr[hidden]{display:none}
dl{display:grid;grid-template-columns:1fr auto;gap:12px;padding:16px;background:#1c0e32;border-radius:12px}dt{color:#cbb6df}dd{margin:0;text-align:right;font-weight:700;overflow-wrap:anywhere}
a{color:#ffd86b}a:focus-visible{outline:3px solid #ffd86b;outline-offset:4px}.note{font-size:.9rem}
</style>${pending || (awaitingCore && confirmation?.status === 'pending_core') ? '<script src="/payments/sepay-checkout.js" defer></script>' : ''}</head><body><main><h1 id="payment-heading">${pending ? 'Quét mã để thanh toán' : 'Trạng thái thanh toán'}</h1>
<p id="payment-description">${pending ? 'Chuyển đúng số tiền và giữ nguyên nội dung chuyển khoản. Trang sẽ tự cập nhật sau khi ngân hàng xác nhận.' : awaitingCore ? 'Đã ghi nhận tiền chuyển khoản nhưng đơn đặt vé chưa được xác nhận. Vui lòng không chuyển thêm tiền và liên hệ hỗ trợ nếu trạng thái không cập nhật.' : 'Giao dịch không còn chờ thanh toán.'}</p>
${config.environment === 'sandbox' ? '<p class="note">Môi trường thử nghiệm: chỉ dùng tính năng mô phỏng giao dịch trên SePay, không chuyển tiền thật.</p>' : ''}
${pending ? `<img id="payment-qr" class="qr" src="${escapeHtml(qrUrl.toString())}" width="300" height="300" alt="Mã VietQR thanh toán đơn vé" loading="eager">` : ''}
<dl><dt>Số tiền</dt><dd>${escapeHtml(formatVnd(transaction.amount))}</dd>
<dt>Ngân hàng</dt><dd>${escapeHtml(config.bankCode)}</dd><dt>Số tài khoản nhận</dt><dd>${escapeHtml(receiver)}</dd>
<dt>Nội dung</dt><dd>${escapeHtml(memo)}</dd><dt>Trạng thái</dt><dd id="payment-status" role="status" aria-live="polite">${escapeHtml(displayStatus)}</dd></dl>
<p id="payment-note" class="note">${pending ? 'Nếu đã chuyển khoản, vui lòng chờ xác nhận. Không chuyển lần thứ hai khi giao dịch đang xử lý.' : awaitingCore ? 'Hãy giữ lại mã giao dịch ngân hàng để được hỗ trợ đối soát.' : `<a href="${returnLink}">Quay lại đơn đặt vé</a>`}</p>
</main></body></html>`;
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
  paymentProvider = 'mock',
  sepayConfig = {},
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
    bookingCode: z.string().regex(/^[A-Z2-9]{8}$/).optional(),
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
      if (paymentProvider === 'sepay' && !parsed.data.bookingCode) {
        return res.status(400).json({ error: { code: 'BOOKING_CODE_REQUIRED', message: 'Booking code is required for SePay' } });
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
    if (paymentProvider === 'sepay') {
      return res.status(501).json({ error: { code: 'REFUND_UNAVAILABLE', message: 'Automatic bank refunds are not available' } });
    }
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

  router.get('/sepay-checkout.js', (req, res) => {
    res.sendFile(sepayCheckoutClientPath);
  });

  router.get('/:id/status', async (req, res, next) => {
    if (paymentProvider !== 'sepay') return res.sendStatus(404);
    if (!requireStore(res)) return;
    const transactionId = requireTransactionId(req, res);
    if (transactionId === null) return;
    res.set('Cache-Control', 'no-store');

    try {
      const transaction = await store.getTransactionById(transactionId);
      if (!transaction) return res.sendStatus(404);
      if (checkoutTokenSecret && !verifyCheckoutToken(req.query.token, transaction, checkoutTokenSecret)) {
        return res.sendStatus(403);
      }

      const resolvedTransaction = await resolveExpiredIfPending(transaction);
      const confirmation = resolvedTransaction.status === 'succeeded' && store.getSepayConfirmation
        ? await store.getSepayConfirmation(resolvedTransaction.id) : null;
      const awaitingCore = resolvedTransaction.status === 'succeeded' && confirmation?.verdict !== true;
      return res.json({
        status: resolvedTransaction.status,
        label: awaitingCore ? 'Đang đối chiếu với đơn đặt vé' : (STATUS_LABELS[resolvedTransaction.status] || resolvedTransaction.status),
        awaitingCore,
        confirmed: resolvedTransaction.status === 'succeeded' && confirmation?.verdict === true,
        keepPolling: resolvedTransaction.status === 'pending' || (awaitingCore && confirmation?.status === 'pending_core'),
        returnUrl: buildReturnUrlWithStatus(resolvedTransaction),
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

      if (paymentProvider === 'sepay') {
        const confirmation = resolvedTransaction.status === 'succeeded' && store.getSepayConfirmation
          ? await store.getSepayConfirmation(resolvedTransaction.id) : null;
        if (resolvedTransaction.status === 'succeeded' && confirmation?.verdict === true) {
          return res.redirect(303, buildReturnUrlWithStatus(resolvedTransaction));
        }
        if (!resolvedTransaction.booking_code) {
          return res.status(503).json({ error: { code: 'PAYMENT_NOT_READY', message: 'Payment is not ready' } });
        }
        return res.status(200).type('html').send(renderSepayCheckoutHtml(resolvedTransaction, sepayConfig, confirmation));
      }

      const token = checkoutTokenSecret ? createCheckoutToken(resolvedTransaction, checkoutTokenSecret) : null;
      return res.status(200).type('html').send(renderMockCheckoutHtml(resolvedTransaction, { token }));
    } catch (error) {
      return next(error);
    }
  });

  router.post('/:id/complete', async (req, res, next) => {
    if (paymentProvider === 'sepay') return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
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
