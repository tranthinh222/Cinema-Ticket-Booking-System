import {
  SignJWT,
  exportPKCS8,
  exportSPKI,
  generateKeyPair,
  importPKCS8,
  importSPKI,
  jwtVerify,
} from 'jose';

export const SERVICE_TOKEN_ALGORITHM = 'EdDSA';
export const DEFAULT_SERVICE_TOKEN_TTL_SECONDS = 60;

function normalizeScope(scope) {
  if (Array.isArray(scope)) {
    return scope.map((s) => String(s).trim()).filter(Boolean).join(' ');
  }
  if (typeof scope === 'string') {
    return scope
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

function hasRequiredScope(tokenScope, requiredScope) {
  if (!requiredScope) {
    return true;
  }
  const granted = new Set(normalizeScope(tokenScope).split(' ').filter(Boolean));
  const required = normalizeScope(requiredScope).split(' ').filter(Boolean);
  return required.every((item) => granted.has(item));
}

/**
 * Generates an Ed25519 key pair exported as PKCS8 (private) and SPKI (public) PEMs.
 */
export async function generateServiceKeyPair() {
  const { privateKey, publicKey } = await generateKeyPair(SERVICE_TOKEN_ALGORITHM, {
    extractable: true,
  });
  return {
    privateKeyPem: await exportPKCS8(privateKey),
    publicKeyPem: await exportSPKI(publicKey),
  };
}

/**
 * Signs a short-lived (default 60s) Ed25519 service-to-service JWT.
 */
export async function signServiceToken({
  privateKeyPem,
  issuer,
  audience,
  scope,
  subject,
  ttlSeconds = DEFAULT_SERVICE_TOKEN_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  if (typeof issuer !== 'string' || issuer.trim().length === 0) {
    throw new TypeError('issuer must be a non-empty string');
  }
  if (typeof audience !== 'string' || audience.trim().length === 0) {
    throw new TypeError('audience must be a non-empty string');
  }
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new TypeError('ttlSeconds must be a positive integer');
  }

  const privateKey = await importPKCS8(privateKeyPem, SERVICE_TOKEN_ALGORITHM);
  const claims = {};
  const normalizedScope = normalizeScope(scope);
  if (normalizedScope) {
    claims.scope = normalizedScope;
  }

  const builder = new SignJWT(claims)
    .setProtectedHeader({ alg: SERVICE_TOKEN_ALGORITHM })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(nowSeconds)
    .setExpirationTime(nowSeconds + ttlSeconds);

  if (subject) {
    builder.setSubject(subject);
  }

  return builder.sign(privateKey);
}

/**
 * Verifies an Ed25519 service-to-service JWT, enforcing algorithm, audience,
 * expiration, optional issuer, and optional required scope(s).
 */
export async function verifyServiceToken({
  token,
  publicKeyPem,
  audience,
  issuer,
  requiredScope,
  nowSeconds,
}) {
  if (typeof token !== 'string' || token.trim().length === 0) {
    throw new Error('Service token is required');
  }
  if (typeof audience !== 'string' || audience.trim().length === 0) {
    throw new TypeError('audience must be a non-empty string');
  }

  const publicKey = await importSPKI(publicKeyPem, SERVICE_TOKEN_ALGORITHM);
  const verifyOptions = {
    algorithms: [SERVICE_TOKEN_ALGORITHM],
    audience,
  };

  if (issuer) {
    verifyOptions.issuer = issuer;
  }
  if (typeof nowSeconds === 'number') {
    verifyOptions.currentDate = new Date(nowSeconds * 1000);
  }

  const { payload, protectedHeader } = await jwtVerify(token, publicKey, verifyOptions);

  if (!hasRequiredScope(payload.scope, requiredScope)) {
    throw new Error(`Missing required scope: ${normalizeScope(requiredScope)}`);
  }

  return { payload, protectedHeader };
}
