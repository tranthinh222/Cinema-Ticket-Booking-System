import crypto from 'node:crypto';

function sha256Digest(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Returns the SHA-256 hex digest of an API key for safe storage or logging.
 */
export function hashApiKey(apiKey) {
  if (typeof apiKey !== 'string' || apiKey.length === 0) {
    throw new TypeError('apiKey must be a non-empty string');
  }
  return crypto.createHash('sha256').update(apiKey, 'utf8').digest('hex');
}

/**
 * Verifies a provided API key against one or more valid keys using
 * constant-time SHA-256 digest comparison to prevent timing side-channels.
 */
export function verifyApiKey(providedKey, validKeys) {
  if (typeof providedKey !== 'string' || providedKey.length === 0) {
    return false;
  }

  const candidates = Array.isArray(validKeys) ? validKeys : [validKeys];
  const nonEmptyCandidates = candidates.filter((key) => typeof key === 'string' && key.length > 0);
  if (nonEmptyCandidates.length === 0) {
    return false;
  }

  const providedDigest = sha256Digest(providedKey);
  let matched = false;

  // Iterate through every candidate so timing does not leak which key matched.
  for (const candidate of nonEmptyCandidates) {
    const candidateDigest = sha256Digest(candidate);
    if (crypto.timingSafeEqual(providedDigest, candidateDigest)) {
      matched = true;
    }
  }

  return matched;
}
