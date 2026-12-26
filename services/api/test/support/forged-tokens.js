// Builds the access tokens an attacker could send, for the security tests (spec 3.1).
// Every token here must be refused with 401 by any route behind authenticate.
import { SignJWT } from 'jose';
import { signAccessToken } from '../../src/auth/tokens.js';
import { getAuthConfig } from '../../src/config/env.js';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

// Replaces the payload but keeps the original signature, as if the token was edited by hand.
export function editClaims(token, changes) {
  const [header, payload, signature] = token.split('.');
  return [header, encode({ ...decode(payload), ...changes }), signature].join('.');
}

function sign(claims, { key, alg = 'HS256', issuer, audience, issuedAt, expiresAt }) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg, typ: 'JWT' })
    .setSubject('1')
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .sign(key);
}

// An admin identity, so that a token that slipped through would reach admin-only code.
export async function forgedAdminTokens(config = getAuthConfig()) {
  const now = Math.floor(Date.now() / 1000);
  const admin = { role: 'admin', cinema_id: null };
  const valid = { key: config.accessSecret, issuer: config.issuer, audience: config.audience, issuedAt: now, expiresAt: now + 900 };
  const { accessToken: customer } = await signAccessToken({ id: 7, role: 'customer' }, { config });

  return {
    'alg none': [encode({ alg: 'none', typ: 'JWT' }), encode({ ...admin, sub: '1', iss: config.issuer, aud: config.audience, iat: now, exp: now + 900 }), ''].join('.'),
    'signed with another key': await sign(admin, { ...valid, key: new TextEncoder().encode('attacker-key-'.padEnd(40, 'x')) }),
    'HS512 instead of HS256': await sign(admin, { ...valid, alg: 'HS512' }),
    'expired': await sign(admin, { ...valid, issuedAt: now - 1000, expiresAt: now - 60 }),
    'other issuer': await sign(admin, { ...valid, issuer: 'someone-else' }),
    'other audience': await sign(admin, { ...valid, audience: 'payment-service' }),
    'customer edited to admin': editClaims(customer, admin),
    'signature removed': `${customer.split('.').slice(0, 2).join('.')}.`,
  };
}
