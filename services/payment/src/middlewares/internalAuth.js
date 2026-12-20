import { hashApiKey, verifyApiKey } from '@cinema/shared/security';

/**
 * Protects server-to-server payment endpoints using x-api-key compared in
 * constant time against INTERNAL_API_KEY_HASH (SHA-256 hex digest).
 */
export function requireInternalApiKey(expectedKeyHashes) {
  return (req, res, next) => {
    const candidates = (Array.isArray(expectedKeyHashes) ? expectedKeyHashes : [expectedKeyHashes])
      .filter((value) => typeof value === 'string')
      .map((value) => value.trim().toLowerCase())
      .filter((value) => value.length > 0);

    if (candidates.length === 0) {
      return res.status(503).json({
        error: {
          code: 'INTERNAL_AUTH_NOT_CONFIGURED',
          message: 'Internal API key verification is not configured',
        },
      });
    }

    const providedKey = req.headers['x-api-key'];
    if (typeof providedKey !== 'string' || providedKey.length === 0) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Missing internal API key',
        },
      });
    }

    const providedHash = hashApiKey(providedKey);
    if (!verifyApiKey(providedHash, candidates)) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Invalid internal API key',
        },
      });
    }

    return next();
  };
}
