// Columns needed to sign a user in. password_hash never leaves the auth module:
// responses go through toPublicUser.
const SIGN_IN_COLUMNS = [
  'id', 'email', 'password_hash', 'full_name', 'phone', 'role', 'cinema_id',
  'email_verified_at', 'locked_until', 'disabled_at',
];

export function createAuthStore(database) {
  return {
    // users.email is citext, so the lookup is case-insensitive in PostgreSQL too.
    findUserByEmail(email) {
      return database('users').where({ email }).first(SIGN_IN_COLUMNS);
    },

    findUserById(id) {
      return database('users').where({ id }).first(SIGN_IN_COLUMNS);
    },

    // One atomic UPDATE, so parallel guesses cannot skip the lock. Reaching the
    // limit locks the account and restarts the counter for after the lock.
    async recordFailedLogin(id) {
      const reachesLimit = 'failed_login_count + 1 >= ?';
      const [row] = await database('users').where({ id }).update({
        failed_login_count: database.raw(`CASE WHEN ${reachesLimit} THEN 0 ELSE failed_login_count + 1 END`, [MAX_FAILED_LOGINS]),
        locked_until: database.raw(`CASE WHEN ${reachesLimit} THEN now() + make_interval(mins => ?) ELSE locked_until END`,
          [MAX_FAILED_LOGINS, LOCK_MINUTES]),
        updated_at: database.fn.now(),
      }, ['locked_until']);
      return row?.locked_until ?? null;
    },

    resetFailedLogins(id) {
      return database('users')
        .where({ id })
        .andWhere((query) => query.where('failed_login_count', '>', 0).orWhereNotNull('locked_until'))
        .update({ failed_login_count: 0, locked_until: null, updated_at: database.fn.now() });
    },
  };
}

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

export function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    phone: user.phone ?? null,
    role: user.role,
    cinema_id: user.cinema_id ?? null,
    email_verified: user.email_verified_at != null,
  };
}
