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
  };
}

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
