import { REFRESH_TOKEN_TTL_DAYS } from './refreshTokens.js';
import { PASSWORD_RESET_TTL_MINUTES, RESEND_COOLDOWN_SECONDS, VERIFICATION_TTL_HOURS } from './verification.js';

// Columns needed to sign a user in. password_hash never leaves the auth module:
// responses go through toPublicUser.
const SIGN_IN_COLUMNS = [
  'id', 'email', 'password_hash', 'full_name', 'phone', 'role', 'cinema_id',
  'email_verified_at', 'locked_until', 'disabled_at',
];
const GOOGLE_COLUMNS = [...SIGN_IN_COLUMNS, 'google_sub'];

export function createAuthStore(database) {
  const insertVerificationToken = (trx, userId, tokenHash) => trx('user_tokens').insert({
    user_id: userId,
    type: 'verify_email',
    token_hash: tokenHash,
    expires_at: trx.raw('now() + make_interval(hours => ?)', [VERIFICATION_TTL_HOURS]),
  });

  const refreshExpiry = (trx) => trx.raw('now() + make_interval(days => ?)', [REFRESH_TOKEN_TTL_DAYS]);
  const sessionMeta = ({ userAgent, ip }) => ({ user_agent: userAgent?.slice(0, 500) ?? null, ip: ip ?? null });

  return {
    // Starts a session: the first refresh token of a new family.
    insertRefreshToken({ userId, tokenHash, familyId, ...meta }) {
      return database('refresh_tokens').insert({
        user_id: userId, token_hash: tokenHash, family_id: familyId, expires_at: refreshExpiry(database), ...sessionMeta(meta),
      });
    },

    // Swaps a refresh token for a new one of the same family. A token that was already
    // swapped must have been copied, so its whole family is revoked (spec 3.1).
    // Answers { status: 'rotated', user } or 'invalid', 'reused', 'disabled'.
    rotateRefreshToken(tokenHash, { tokenHash: nextHash, ...meta }) {
      return database.transaction(async (trx) => {
        // The row lock makes a parallel rotation of the same token wait, then count as reuse.
        const row = await trx('refresh_tokens as t')
          .join('users as u', 'u.id', 't.user_id')
          .where('t.token_hash', tokenHash)
          .forUpdate()
          .first('t.id as token_id', 't.family_id', 't.revoked_at',
            trx.raw('t.expires_at > now() AS active'), ...SIGN_IN_COLUMNS.map((column) => `u.${column}`));
        if (!row) return { status: 'invalid' };
        const { token_id: tokenId, family_id: familyId, revoked_at: revokedAt, active, ...user } = row;
        const revokeFamily = () => trx('refresh_tokens').where({ family_id: familyId }).whereNull('revoked_at')
          .update({ revoked_at: trx.fn.now() });

        if (revokedAt) {
          await revokeFamily();
          return { status: 'reused' };
        }
        if (!active) return { status: 'invalid' };
        if (user.disabled_at) {
          await revokeFamily();
          return { status: 'disabled' };
        }
        await trx('refresh_tokens').where({ id: tokenId }).update({ revoked_at: trx.fn.now() });
        await trx('refresh_tokens').insert({
          user_id: user.id, token_hash: nextHash, family_id: familyId, previous_token_id: tokenId,
          expires_at: refreshExpiry(trx), ...sessionMeta(meta),
        });
        return { status: 'rotated', user };
      });
    },

    // Signs out one session: every token of the family the token belongs to.
    revokeSession(tokenHash) {
      return database('refresh_tokens')
        .whereIn('family_id', database('refresh_tokens').select('family_id').where({ token_hash: tokenHash }))
        .whereNull('revoked_at')
        .update({ revoked_at: database.fn.now() });
    },

    // Signs out every session of a user (password change, disabled account).
    revokeAllSessions(userId) {
      return database('refresh_tokens').where({ user_id: userId }).whereNull('revoked_at')
        .update({ revoked_at: database.fn.now() });
    },

    // Creates the customer and its first verification token together.
    // Returns undefined when the email is already registered.
    createCustomer({ email, passwordHash, fullName, phone }, tokenHash) {
      return database.transaction(async (trx) => {
        const [user] = await trx('users')
          .insert({ email, password_hash: passwordHash, full_name: fullName, phone: phone ?? null, role: 'customer' })
          .onConflict('email').ignore()
          .returning(SIGN_IN_COLUMNS);
        if (user) await insertVerificationToken(trx, user.id, tokenHash);
        return user;
      });
    },

    // A Google subject is stable even if its email later changes. Email linking
    // and creation share one transaction so parallel first sign-ins cannot fork accounts.
    findOrCreateGoogleCustomer({ sub, email, fullName, allowEmailLink }) {
      return database.transaction(async (trx) => {
        const linked = await trx('users').where({ google_sub: sub }).forUpdate().first(GOOGLE_COLUMNS);
        if (linked) return { user: linked };

        let user = await trx('users').where({ email }).forUpdate().first(GOOGLE_COLUMNS);
        if (!user) {
          const [created] = await trx('users').insert({
            email, google_sub: sub, password_hash: null, full_name: fullName,
            role: 'customer', email_verified_at: trx.fn.now(),
          }).onConflict('email').ignore().returning(GOOGLE_COLUMNS);
          if (created) return { user: created };
          user = await trx('users').where({ email }).forUpdate().first(GOOGLE_COLUMNS);
        }

        if (user.role !== 'customer') return { status: 'not_customer' };
        if (user.google_sub && user.google_sub !== sub) return { status: 'different_google_account' };
        if (user.disabled_at) return { status: 'disabled' };
        if (!allowEmailLink) return { status: 'link_requires_password' };
        const [updated] = await trx('users').where({ id: user.id }).update({
          google_sub: sub,
          email_verified_at: user.email_verified_at ?? trx.fn.now(),
          updated_at: trx.fn.now(),
        }, GOOGLE_COLUMNS);
        return { user: updated };
      });
    },

    // Replaces the pending verification token. Returns undefined when no email
    // should be sent: unknown, verified or disabled account, or cooldown.
    renewVerificationToken(email, tokenHash) {
      return database.transaction(async (trx) => {
        // The row lock makes parallel requests respect the cooldown.
        const user = await trx('users').where({ email }).forUpdate().first(SIGN_IN_COLUMNS);
        if (!user || user.email_verified_at || user.disabled_at) return undefined;
        const tokens = () => trx('user_tokens').where({ user_id: user.id, type: 'verify_email' });
        const recent = await tokens()
          .where('created_at', '>', trx.raw('now() - make_interval(secs => ?)', [RESEND_COOLDOWN_SECONDS]))
          .first('id');
        if (recent) return undefined;
        await tokens().whereNull('used_at').update({ used_at: trx.fn.now() });
        await insertVerificationToken(trx, user.id, tokenHash);
        return user;
      });
    },

    // Returns whether the account is verified. Opening the same link twice is
    // fine: a token of an already verified account still answers true.
    verifyEmail(tokenHash) {
      return database.transaction(async (trx) => {
        const row = await trx('user_tokens as t')
          .join('users as u', 'u.id', 't.user_id')
          .where({ 't.token_hash': tokenHash, 't.type': 'verify_email' })
          .forUpdate()
          .first('t.user_id', 'u.email_verified_at', trx.raw('(t.used_at IS NULL AND t.expires_at > now()) AS usable'));
        if (!row) return false;
        if (row.email_verified_at) return true;
        if (!row.usable) return false;
        await trx('users').where({ id: row.user_id })
          .update({ email_verified_at: trx.fn.now(), updated_at: trx.fn.now() });
        await trx('user_tokens').where({ user_id: row.user_id, type: 'verify_email' }).whereNull('used_at')
          .update({ used_at: trx.fn.now() });
        return true;
      });
    },

    // Replaces any pending reset token with a new one valid for 30 minutes. Returns
    // undefined when no email should be sent: unknown or disabled account, or cooldown.
    renewPasswordResetToken(email, tokenHash) {
      return database.transaction(async (trx) => {
        // The row lock makes parallel requests respect the cooldown.
        const user = await trx('users').where({ email }).forUpdate().first(SIGN_IN_COLUMNS);
        if (!user || user.disabled_at) return undefined;
        const tokens = () => trx('user_tokens').where({ user_id: user.id, type: 'reset_password' });
        const recent = await tokens()
          .where('created_at', '>', trx.raw('now() - make_interval(secs => ?)', [RESEND_COOLDOWN_SECONDS]))
          .first('id');
        if (recent) return undefined;
        await tokens().whereNull('used_at').update({ used_at: trx.fn.now() });
        await trx('user_tokens').insert({
          user_id: user.id,
          type: 'reset_password',
          token_hash: tokenHash,
          expires_at: trx.raw('now() + make_interval(mins => ?)', [PASSWORD_RESET_TTL_MINUTES]),
        });
        return user;
      });
    },

    // Sets a new password with a reset token. The token works once; every session
    // is signed out and a sign-in lock is lifted. Opening the link proves the email,
    // so an unverified account becomes verified. Returns whether it succeeded.
    resetPassword(tokenHash, passwordHash) {
      return database.transaction(async (trx) => {
        const row = await trx('user_tokens as t')
          .join('users as u', 'u.id', 't.user_id')
          .where({ 't.token_hash': tokenHash, 't.type': 'reset_password' })
          .forUpdate()
          .first('t.user_id', 'u.disabled_at', trx.raw('(t.used_at IS NULL AND t.expires_at > now()) AS usable'));
        if (!row || !row.usable || row.disabled_at) return false;
        await trx('users').where({ id: row.user_id }).update({
          password_hash: passwordHash,
          failed_login_count: 0,
          locked_until: null,
          email_verified_at: trx.raw('coalesce(email_verified_at, now())'),
          updated_at: trx.fn.now(),
        });
        await trx('user_tokens').where({ user_id: row.user_id, type: 'reset_password' }).whereNull('used_at')
          .update({ used_at: trx.fn.now() });
        await trx('refresh_tokens').where({ user_id: row.user_id }).whereNull('revoked_at')
          .update({ revoked_at: trx.fn.now() });
        return true;
      });
    },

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
