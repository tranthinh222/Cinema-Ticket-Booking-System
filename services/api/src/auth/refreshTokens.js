import { randomBytes, randomUUID } from 'node:crypto';
import { hashToken } from './verification.js';

export const REFRESH_TOKEN_TTL_DAYS = 7;
export const REFRESH_COOKIE = 'refresh_token';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

// HttpOnly: scripts cannot read it. Path: only /api/auth/refresh and /logout receive it.
export const refreshCookieOptions = Object.freeze({
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/api/auth',
});

export const refreshCookieMaxAge = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

// The raw value only lives in the cookie; the database keeps its SHA-256 hash.
export function createRefreshToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

// Tokens rotated from the same sign-in share a family, revoked together on reuse.
export const newFamilyId = () => randomUUID();

export const isRefreshToken = (value) => typeof value === 'string' && TOKEN_PATTERN.test(value);
