import { isRole } from '../auth/roles.js';
import { HttpError } from '../errors/httpError.js';

// Allows only the given roles; use after authenticate:
//   router.post('/movies', authenticate, authorize('admin'), handler);
//   router.get('/check-in', authenticate, authorize('staff', 'manager', 'admin'), handler);
// The check runs on the server, so hiding a button on the client is never enough.
export function authorize(...roles) {
  const allowed = roles.flat();
  if (allowed.length === 0 || !allowed.every(isRole)) {
    throw new TypeError(`authorize needs one or more of the roles customer, staff, manager, admin: ${allowed}`);
  }
  return function authorizeRole(req, res, next) {
    if (!req.user) {
      // authenticate did not run before this middleware.
      throw new HttpError(401, 'Authentication required', {
        code: 'AUTH_REQUIRED',
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
    if (!allowed.includes(req.user.role)) {
      throw new HttpError(403, 'You do not have permission to perform this action', { code: 'FORBIDDEN' });
    }
    next();
  };
}
