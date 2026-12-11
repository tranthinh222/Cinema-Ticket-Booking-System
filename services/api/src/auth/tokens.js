import { errors, jwtVerify, SignJWT } from 'jose';
import { getAuthConfig } from '../config/env.js';
import { HttpError } from '../errors/httpError.js';
import { isRole } from './roles.js';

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

const CLOCK_TOLERANCE_SECONDS = 5;
const challenge = { 'WWW-Authenticate': 'Bearer' };

function invalidToken() {
  return new HttpError(401, 'Invalid access token', { code: 'INVALID_TOKEN', headers: challenge });
}

// Verifies signature, algorithm (HS256 only, so `alg: none` is refused), iss,
// aud and exp, then returns the signed-in principal. Any failure is a 401.
export async function verifyAccessToken(token, { config = getAuthConfig(), now = Date.now() } = {}) {
  if (typeof token !== 'string' || token.length === 0) throw invalidToken();
  let payload;
  try {
    ({ payload } = await jwtVerify(token, config.accessSecret, {
      algorithms: [ACCESS_TOKEN_ALGORITHM],
      issuer: config.issuer,
      audience: config.audience,
      requiredClaims: ['sub', 'iat', 'exp'],
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      currentDate: new Date(now),
    }));
  } catch (cause) {
    if (cause instanceof errors.JWTExpired) {
      throw new HttpError(401, 'Access token expired', { code: 'TOKEN_EXPIRED', headers: challenge });
    }
    throw invalidToken();
  }

  const id = /^[1-9]\d{0,9}$/.test(payload.sub) ? Number(payload.sub) : NaN;
  const cinemaId = payload.cinema_id;
  if (!Number.isSafeInteger(id) || !isRole(payload.role)
    || !(cinemaId === null || (Number.isInteger(cinemaId) && cinemaId > 0))) {
    throw invalidToken();
  }
  return { id, role: payload.role, cinema_id: cinemaId };
}
