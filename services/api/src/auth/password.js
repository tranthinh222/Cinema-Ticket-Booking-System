import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';

export const BCRYPT_ROUNDS = 12;
// bcrypt only uses the first 72 bytes of a password.
export const MAX_PASSWORD_BYTES = 72;

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new TypeError('Password must be a non-empty string');
  }
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

let dummyHash;

// Compares against a stored hash. When the account does not exist (hash is
// null) it still runs one bcrypt comparison, so response time does not reveal
// which emails are registered.
export async function verifyPassword(password, hash) {
  if (typeof password !== 'string') return false;
  if (typeof hash !== 'string') {
    dummyHash ??= bcrypt.hash(randomBytes(16).toString('hex'), BCRYPT_ROUNDS);
    await bcrypt.compare(password, await dummyHash);
    return false;
  }
  return bcrypt.compare(password, hash);
}
