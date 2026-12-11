import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value) => createHash('sha256').update(value).digest();

/**
 * Server-to-server authentication: the caller sends the shared secret in `X-API-Key`.
 * Keys are compared as SHA-256 digests with timingSafeEqual so the comparison time
 * does not leak the key length or how many leading characters matched.
 */
export function requireApiKey(keys) {
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new Error('requireApiKey needs at least one API key');
  }
  const expected = keys.map(digest);

  return (req, res, next) => {
    const provided = req.get('x-api-key');
    if (!provided) {
      return res.status(401).json({ error: { code: 'API_KEY_MISSING', message: 'Missing X-API-Key header' } });
    }
    const actual = digest(provided);
    // Check every key (no early exit) to keep timing independent of which key matched.
    const valid = expected.reduce((ok, key) => timingSafeEqual(key, actual) || ok, false);
    if (!valid) {
      return res.status(401).json({ error: { code: 'API_KEY_INVALID', message: 'Invalid API key' } });
    }
    next();
  };
}
