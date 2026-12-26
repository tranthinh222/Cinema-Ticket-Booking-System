import { HttpError } from '../errors/httpError.js';

// For endpoints that act on a cookie (/auth/refresh, /auth/logout): a cookie is sent
// whatever page made the request, so the Origin header must name an allowed site.
// Browsers always send Origin on POST; a missing one is refused too (spec 3.1, CSRF).
export function requireTrustedOrigin(allowedOrigins) {
  const allowed = new Set(allowedOrigins);
  return function trustedOrigin(req, res, next) {
    if (!allowed.has(req.get('origin'))) {
      throw new HttpError(403, 'Request origin is not allowed', { code: 'ORIGIN_NOT_ALLOWED' });
    }
    next();
  };
}
