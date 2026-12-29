import { createHash, randomBytes } from 'node:crypto';
import { getNotificationConfig } from '../config/env.js';
import { notificationHeaders } from '../notifications/headers.js';

export const VERIFICATION_TTL_HOURS = 24;
// Minimum time between two verification or password reset emails to the same account.
export const RESEND_COOLDOWN_SECONDS = 60;
export const PASSWORD_RESET_TTL_MINUTES = 30;
const REQUEST_TIMEOUT_MS = 5000;

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

// The raw token only travels in the email; the database keeps its SHA-256 hash.
export function createVerificationToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

// Asks the notification service to send the verification link. Throws when the
// email was not accepted; messages never include the token, the API key or the
// service token.
export function createVerificationMailer({ config, request = fetch } = {}) {
  return async function sendVerificationEmail(user, token) {
    const settings = config ?? getNotificationConfig();
    const { url, clientOrigin } = settings;
    const response = await request(`${url}/api/notifications/emails`, {
      method: 'POST',
      headers: await notificationHeaders(settings),
      body: JSON.stringify({
        type: 'verify_email',
        to: user.email,
        referenceId: user.id,
        // One email per token, even if the request is repeated.
        idempotencyKey: `verify_email:user:${user.id}:${hashToken(token).slice(0, 16)}`,
        data: {
          fullName: user.full_name,
          verifyUrl: `${clientOrigin}/verify-email?token=${token}`,
          expiresInHours: VERIFICATION_TTL_HOURS,
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`Notification service answered ${response.status}`);
  };
}

// Asks the notification service to send the password reset link. Same rules as the
// verification mailer: throws when the email was not accepted, never logs the token.
export function createPasswordResetMailer({ config, request = fetch } = {}) {
  return async function sendPasswordResetEmail(user, token) {
    const settings = config ?? getNotificationConfig();
    const { url, clientOrigin } = settings;
    const response = await request(`${url}/api/notifications/emails`, {
      method: 'POST',
      headers: await notificationHeaders(settings),
      body: JSON.stringify({
        type: 'reset_password',
        to: user.email,
        referenceId: user.id,
        idempotencyKey: `reset_password:user:${user.id}:${hashToken(token).slice(0, 16)}`,
        data: {
          fullName: user.full_name,
          resetUrl: `${clientOrigin}/reset-password?token=${token}`,
          expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`Notification service answered ${response.status}`);
  };
}
