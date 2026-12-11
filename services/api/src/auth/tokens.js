import { SignJWT } from 'jose';
import { getAuthConfig } from '../config/env.js';

// Access tokens live 15 minutes (spec 3.1); the client keeps them in memory only.
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const ACCESS_TOKEN_ALGORITHM = 'HS256';

// Claims carry only what authorization needs: who (sub), which role, and the
// cinema a staff member or manager belongs to (used by scopeToCinema).
export async function signAccessToken(user, { config = getAuthConfig(), now = Date.now() } = {}) {
  if (!Number.isInteger(user?.id) || typeof user.role !== 'string') {
    throw new TypeError('signAccessToken needs a user with an integer id and a role');
  }
  const issuedAt = Math.floor(now / 1000);
  const accessToken = await new SignJWT({ role: user.role, cinema_id: user.cinema_id ?? null })
    .setProtectedHeader({ alg: ACCESS_TOKEN_ALGORITHM, typ: 'JWT' })
    .setSubject(String(user.id))
    .setIssuer(config.issuer)
    .setAudience(config.audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + ACCESS_TOKEN_TTL_SECONDS)
    .sign(config.accessSecret);
  return { accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
}
