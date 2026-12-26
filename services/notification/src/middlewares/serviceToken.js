import { createPublicKey } from 'node:crypto';
import { DEFAULT_SERVICE_TOKEN_TTL_SECONDS, verifyServiceToken } from '@cinema/shared/security';

export const SERVICE_TOKEN_AUDIENCE = 'cinema-notification';
export const SERVICE_TOKEN_SCOPE = 'notifications:send';
// Tolerated clock difference between the calling service and this one.
const CLOCK_SKEW_SECONDS = 5;
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

const refuse = (res, status, code, message) => {
  if (status === 401) res.set('WWW-Authenticate', 'Bearer realm="cinema-notification"');
  return res.status(status).json({ error: { code, message } });
};

function assertEd25519PublicKey(pem) {
  let key;
  try {
    key = createPublicKey(pem);
  } catch {
    throw new Error('requireServiceToken needs an Ed25519 public key in PEM (SPKI) format');
  }
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error(`requireServiceToken needs an Ed25519 public key, got ${key.asymmetricKeyType}`);
  }
}

/**
 * Server-to-server authentication with a short-lived Ed25519 (EdDSA) JWT sent as
 * `Authorization: Bearer <token>` (spec 3.1). The token must be signed by one of the
 * configured public keys, name this service in `aud`, come from an allowed `iss`,
 * carry the required `scope`, and live at most 60 seconds (`exp - iat`).
 *
 * Every failure returns the same 401 body, so callers cannot probe which check failed.
 * Only a valid token without the scope gets 403.
 */
export function requireServiceToken({
  publicKeys,
  audience = SERVICE_TOKEN_AUDIENCE,
  issuers,
  scope = SERVICE_TOKEN_SCOPE,
  maxTtlSeconds = DEFAULT_SERVICE_TOKEN_TTL_SECONDS,
  now = () => Math.floor(Date.now() / 1000),
} = {}) {
  if (!Array.isArray(publicKeys) || publicKeys.length === 0) {
    throw new Error('requireServiceToken needs at least one public key');
  }
  if (!Array.isArray(issuers) || issuers.length === 0) {
    throw new Error('requireServiceToken needs at least one allowed issuer');
  }
  publicKeys.forEach(assertEd25519PublicKey);
  const allowedIssuers = new Set(issuers);

  async function verifyWithAnyKey(token, nowSeconds) {
    for (const publicKeyPem of publicKeys) {
      try {
        // eslint-disable-next-line no-await-in-loop
        return (await verifyServiceToken({ token, publicKeyPem, audience, nowSeconds })).payload;
      } catch {
        // Try the next key (several keys are accepted during rotation).
      }
    }
    return undefined;
  }

  return async (req, res, next) => {
    const header = req.get('authorization');
    if (!header) {
      return refuse(res, 401, 'SERVICE_TOKEN_MISSING', 'Missing service token');
    }
    const match = BEARER.exec(header);
    const nowSeconds = now();
    const payload = match && (await verifyWithAnyKey(match[1], nowSeconds));

    const valid = payload
      && allowedIssuers.has(payload.iss)
      && Number.isInteger(payload.iat)
      && Number.isInteger(payload.exp)
      && payload.exp - payload.iat <= maxTtlSeconds
      && payload.iat <= nowSeconds + CLOCK_SKEW_SECONDS;
    if (!valid) {
      return refuse(res, 401, 'SERVICE_TOKEN_INVALID', 'Invalid service token');
    }

    const granted = typeof payload.scope === 'string' ? payload.scope.split(' ') : [];
    if (!granted.includes(scope)) {
      return refuse(res, 403, 'SERVICE_TOKEN_SCOPE', 'Service token does not allow this action');
    }

    req.serviceCaller = payload.iss;
    next();
  };
}
