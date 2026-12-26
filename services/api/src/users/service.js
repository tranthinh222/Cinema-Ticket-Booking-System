import { hashPassword, verifyPassword } from '../auth/password.js';
import { HttpError } from '../errors/httpError.js';
import { toAdminUser } from './store.js';

const CINEMA_ROLES = new Set(['staff', 'manager']);

const invalidToken = () => new HttpError(401, 'Invalid access token', {
  code: 'INVALID_TOKEN', headers: { 'WWW-Authenticate': 'Bearer' },
});
const accountDisabled = () => new HttpError(403, 'This account has been disabled', { code: 'ACCOUNT_DISABLED' });
const notFound = () => new HttpError(404, 'Resource not found', { code: 'NOT_FOUND' });

// Works out the new role, cinema and status of an account from an admin's request.
// Returns only the columns that change, and whether the user must sign in again.
export async function planAccessChange(current, body, { cinemaExists, now }) {
  const role = body.role ?? current.role;
  let cinemaId = null;
  if (CINEMA_ROLES.has(role)) {
    cinemaId = body.cinema_id !== undefined ? body.cinema_id : current.cinema_id;
    if (cinemaId == null) {
      throw new HttpError(400, 'Staff and managers must be assigned to a cinema', { code: 'CINEMA_REQUIRED' });
    }
    if (cinemaId !== current.cinema_id && !await cinemaExists(cinemaId)) {
      throw new HttpError(400, 'This cinema does not exist', { code: 'CINEMA_NOT_FOUND' });
    }
  } else if (body.cinema_id != null) {
    throw new HttpError(400, 'Only staff and managers belong to a cinema', { code: 'CINEMA_NOT_ALLOWED' });
  }

  const changes = {};
  if (role !== current.role) changes.role = role;
  if (cinemaId !== (current.cinema_id ?? null)) changes.cinema_id = cinemaId;
  const disabling = body.disabled === true && current.disabled_at == null;
  if (disabling) changes.disabled_at = now;
  if (body.disabled === false && current.disabled_at != null) changes.disabled_at = null;

  // Old sessions carry the old role and cinema: end them so the change applies at once.
  return { changes, revokeSessions: disabling || 'role' in changes || 'cinema_id' in changes };
}

export function createUserService({ store, clock = () => new Date() }) {
  // A deleted account is an invalid token; a disabled one is refused like everywhere else.
  async function refuseMissingOrDisabled(id) {
    const user = await store.findUser(id);
    if (!user) throw invalidToken();
    if (user.disabled_at) throw accountDisabled();
    return user;
  }

  return {
    async updateProfile(userId, body) {
      const user = await store.updateProfile(userId, body);
      if (!user) await refuseMissingOrDisabled(userId);
      return toAdminUser(user, clock());
    },

    async changePassword(userId, { current_password: currentPassword, new_password: newPassword }) {
      const row = await store.findPasswordHash(userId);
      if (!row) throw invalidToken();
      if (row.disabled_at) throw accountDisabled();
      // 400 rather than 401: the session is fine, only the typed password is wrong.
      if (!await verifyPassword(currentPassword, row.password_hash)) {
        throw new HttpError(400, 'The current password is incorrect', { code: 'INVALID_CURRENT_PASSWORD' });
      }
      if (!await store.updatePassword(userId, await hashPassword(newPassword))) throw invalidToken();
      return { message: 'Password changed. Please sign in again', sessions_revoked: true };
    },

    listUsers(query, pagination) {
      return store.list(query, pagination);
    },

    async getUser(id) {
      const user = await store.findUser(id);
      if (!user) throw notFound();
      return toAdminUser(user, clock());
    },

    async updateAccess(actorId, id, body) {
      // An admin cannot lock themselves out, and the last way back in stays open.
      if (id === actorId && ((body.role !== undefined && body.role !== 'admin') || body.disabled === true)) {
        throw new HttpError(409, 'You cannot remove your own admin access', { code: 'CANNOT_CHANGE_OWN_ACCESS' });
      }
      const user = await store.updateAccess(id, (current, { cinemaExists }) =>
        planAccessChange(current, body, { cinemaExists, now: clock() }));
      if (!user) throw notFound();
      return toAdminUser(user, clock());
    },
  };
}
