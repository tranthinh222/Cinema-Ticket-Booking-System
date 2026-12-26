import { signServiceToken } from '@cinema/shared/security';

export const NOTIFICATION_SCOPE = 'notifications:send';

/**
 * Headers for a call to the notification service: the shared API key and, when a
 * signing key is configured, a fresh Ed25519 service token (60 seconds, spec 3.1).
 * A new token is signed for every request so a leaked one expires almost at once.
 */
export async function notificationHeaders(config, extra = {}) {
  const headers = { 'Content-Type': 'application/json', 'X-API-Key': config.apiKey, ...extra };
  if (config.serviceToken) {
    const { privateKeyPem, issuer, audience } = config.serviceToken;
    const token = await signServiceToken({ privateKeyPem, issuer, audience, scope: NOTIFICATION_SCOPE });
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}
