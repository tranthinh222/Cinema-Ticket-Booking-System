import { createHash, randomBytes } from 'node:crypto';

export const VERIFICATION_TTL_HOURS = 24;
// Minimum time between two verification emails to the same account.
export const RESEND_COOLDOWN_SECONDS = 60;

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

// The raw token only travels in the email; the database keeps its SHA-256 hash.
export function createVerificationToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}
