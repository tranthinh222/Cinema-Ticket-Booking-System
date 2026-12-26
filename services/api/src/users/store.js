import { createPaginationMetadata } from '../middlewares/paginate.js';

const USER_COLUMNS = [
  'u.id', 'u.email', 'u.full_name', 'u.phone', 'u.role', 'u.cinema_id', 'u.email_verified_at',
  'u.locked_until', 'u.disabled_at', 'u.created_at', 'c.name as cinema_name',
];

// Escapes LIKE wildcards so that a search for "50%" matches the text literally.
const likePattern = (text) => `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;

export function toAdminUser(row, now = new Date()) {
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    phone: row.phone ?? null,
    role: row.role,
    cinema_id: row.cinema_id ?? null,
    cinema_name: row.cinema_name ?? null,
    email_verified: row.email_verified_at != null,
    disabled: row.disabled_at != null,
    locked: row.locked_until != null && new Date(row.locked_until) > now,
    created_at: new Date(row.created_at).toISOString(),
  };
}

export function createUserStore(database) {
  const users = (connection = database) => connection('users as u').leftJoin('cinemas as c', 'c.id', 'u.cinema_id');
  const revokeSessions = (connection, userId) => connection('refresh_tokens')
    .where({ user_id: userId }).whereNull('revoked_at').update({ revoked_at: connection.fn.now() });

  return {
    async findUser(id) {
      return users().where('u.id', id).first(USER_COLUMNS);
    },

    findPasswordHash(id) {
      return database('users').where({ id }).first('password_hash', 'disabled_at');
    },

    async updateProfile(id, { full_name: fullName, phone }) {
      const changes = { updated_at: database.fn.now() };
      if (fullName !== undefined) changes.full_name = fullName;
      if (phone !== undefined) changes.phone = phone;
      const [row] = await database('users').where({ id }).whereNull('disabled_at').update(changes, ['id']);
      return row ? this.findUser(id) : undefined;
    },

    // A new password signs out every session, so a stolen session ends with it.
    updatePassword(id, passwordHash) {
      return database.transaction(async (trx) => {
        const updated = await trx('users').where({ id })
          .update({ password_hash: passwordHash, updated_at: trx.fn.now() });
        if (updated) await revokeSessions(trx, id);
        return updated > 0;
      });
    },

    list({ q, role, status, cinema_id: cinemaId }, pagination) {
      return database.transaction(async (trx) => {
        const query = users(trx);
        if (q !== undefined) {
          const pattern = likePattern(q);
          query.where((match) => match.whereILike('u.email', pattern).orWhereILike('u.full_name', pattern));
        }
        if (role !== undefined) query.where('u.role', role);
        if (status === 'active') query.whereNull('u.disabled_at');
        if (status === 'disabled') query.whereNotNull('u.disabled_at');
        if (cinemaId !== undefined) query.where('u.cinema_id', cinemaId);
        const [{ count }] = await query.clone().count('u.id as count');
        const rows = await query.select(USER_COLUMNS).orderBy('u.created_at', 'desc').orderBy('u.id', 'desc')
          .limit(pagination.limit).offset(pagination.offset);
        return { data: rows.map((row) => toAdminUser(row)), pagination: createPaginationMetadata(pagination, Number(count)) };
      }, { isolationLevel: 'repeatable read', readOnly: true });
    },

    // decide(current) returns the columns to write, or throws. The row stays locked
    // meanwhile, so two admins cannot apply conflicting changes at once.
    updateAccess(id, decide) {
      return database.transaction(async (trx) => {
        const current = await trx('users').where({ id }).forUpdate()
          .first('id', 'role', 'cinema_id', 'disabled_at');
        if (!current) return undefined;
        const cinemaExists = (cinemaId) => trx('cinemas').where({ id: cinemaId }).first('id').then(Boolean);
        const { changes, revokeSessions: signOut } = await decide(current, { cinemaExists });
        if (Object.keys(changes).length) {
          await trx('users').where({ id }).update({ ...changes, updated_at: trx.fn.now() });
        }
        if (signOut) await revokeSessions(trx, id);
        return users(trx).where('u.id', id).first(USER_COLUMNS);
      });
    },
  };
}
