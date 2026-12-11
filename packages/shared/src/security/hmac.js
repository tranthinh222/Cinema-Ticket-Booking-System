import crypto from 'node:crypto';

export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;
const SIGNATURE_PREFIX = 'sha256=';

function normalizeBody(body) {
  if (body === undefined || body === null) {
    return '';
  }
  if (typeof body === 'string') {
    return body;
  }
  if (Buffer.isBuffer(body)) {
    return body.toString('utf8');
  }
  return JSON.stringify(body);
}

/**
 * Builds the canonical signed string for a webhook event:
 * `${timestamp}.${eventId}.${rawBody}`.
 */
export function buildWebhookPayload({ timestamp, eventId, body }) {
  return `${timestamp}.${eventId}.${normalizeBody(body)}`;
}

/**
 * Signs a webhook payload with HMAC-SHA256, binding timestamp and eventId
 * to protect against tampering and replay attacks.
 */
export function signWebhook({ secret, timestamp, eventId, body }) {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new TypeError('secret must be a non-empty string');
  }
  if (!Number.isInteger(timestamp) || timestamp <= 0) {
    throw new TypeError('timestamp must be a positive integer (Unix seconds)');
  }
  if (typeof eventId !== 'string' || eventId.trim().length === 0) {
    throw new TypeError('eventId must be a non-empty string');
  }

  const payload = buildWebhookPayload({ timestamp, eventId, body });
  const digest = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');

  return {
    timestamp,
    eventId,
    signature: `${SIGNATURE_PREFIX}${digest}`,
  };
}

/**
 * Verifies an incoming webhook's HMAC-SHA256 signature and timestamp window
 * (default 5 minutes / 300 seconds) using constant-time comparison.
 */
export function verifyWebhookSignature({
  secret,
  signature,
  timestamp,
  eventId,
  body,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
}) {
  if (typeof secret !== 'string' || secret.length === 0) {
    return { valid: false, reason: 'MISSING_SECRET' };
  }

  const parsedTimestamp = Number(timestamp);
  if (!Number.isInteger(parsedTimestamp) || parsedTimestamp <= 0) {
    return { valid: false, reason: 'INVALID_TIMESTAMP' };
  }

  if (typeof eventId !== 'string' || eventId.trim().length === 0) {
    return { valid: false, reason: 'MISSING_EVENT_ID' };
  }

  if (typeof signature !== 'string' || !signature.startsWith(SIGNATURE_PREFIX)) {
    return { valid: false, reason: 'INVALID_SIGNATURE_FORMAT' };
  }

  if (Math.abs(nowSeconds - parsedTimestamp) > toleranceSeconds) {
    return { valid: false, reason: 'TIMESTAMP_OUT_OF_RANGE' };
  }

  const hexPart = signature.slice(SIGNATURE_PREFIX.length);
  if (!/^[0-9a-f]{64}$/i.test(hexPart)) {
    return { valid: false, reason: 'INVALID_SIGNATURE_FORMAT' };
  }

  const payload = buildWebhookPayload({ timestamp: parsedTimestamp, eventId, body });
  const expectedDigest = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest();
  const actualDigest = Buffer.from(hexPart, 'hex');

  if (actualDigest.length !== expectedDigest.length || !crypto.timingSafeEqual(actualDigest, expectedDigest)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  return { valid: true };
}
