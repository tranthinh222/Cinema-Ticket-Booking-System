import { verifyAccessToken } from '../auth/tokens.js';
import { HttpError } from '../errors/httpError.js';

const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

// Requires `Authorization: Bearer <access token>`. On success req.user is
//   { id, role, cinema_id }
// for the next middleware (authorize, scopeToCinema) and the route handler.
// Tokens are read from the header only, never from cookies, so this is not CSRF-prone.
export function createAuthenticate(tokenOptions) {
  return async function authenticate(req, res, next) {
    const header = req.get('authorization');
    if (!header) {
      throw new HttpError(401, 'Authentication required', {
        code: 'AUTH_REQUIRED',
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    const match = BEARER.exec(header.trim());
    if (!match) {
      throw new HttpError(401, 'Invalid access token', {
        code: 'INVALID_TOKEN',
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    req.user = await verifyAccessToken(match[1], tokenOptions);
    next();
  };
}

export const authenticate = createAuthenticate();
