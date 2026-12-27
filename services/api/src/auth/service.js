import { HttpError } from '../errors/httpError.js';
import { hashPassword, verifyPassword } from './password.js';
import { toPublicUser } from './store.js';
import { signAccessToken } from './tokens.js';
import { createRefreshToken, isRefreshToken, newFamilyId } from './refreshTokens.js';
import { createVerificationMailer, createVerificationToken, hashToken } from './verification.js';

// Same answer for an unknown email and a wrong password (no user enumeration).
const invalidCredentials = () => new HttpError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' });

function accountLocked(lockedUntil, now) {
  const retryAfter = Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - now) / 1000));
  return new HttpError(423, 'Too many failed sign-in attempts. Try again later', {
    code: 'ACCOUNT_LOCKED',
    headers: { 'Retry-After': String(retryAfter) },
  });
}

export function createAuthService({
  store, tokenOptions = {}, clock = Date.now, sendVerificationEmail = createVerificationMailer(),
}) {
  // A mail failure must not undo a sign-up: the customer can ask for a new link.
  async function trySendVerification(user, token) {
    try {
      await sendVerificationEmail(user, token);
      return true;
    } catch (error) {
      console.error('Verification email not sent', { userId: user.id, reason: error.message });
      return false;
    }
  }

  return {
    // Returns the raw refresh token to put in the cookie.
    async startSession(userId, meta = {}) {
      const { token, tokenHash } = createRefreshToken();
      await store.insertRefreshToken({ userId, tokenHash, familyId: newFamilyId(), ...meta });
      return token;
    },

    async refresh(token, meta = {}) {
      const signInAgain = (code, message) => new HttpError(401, message, { code });
      if (token === undefined) throw signInAgain('REFRESH_TOKEN_MISSING', 'No session to refresh');
      if (!isRefreshToken(token)) throw signInAgain('INVALID_REFRESH_TOKEN', 'Invalid or expired session');
      const next = createRefreshToken();
      const result = await store.rotateRefreshToken(hashToken(token), { tokenHash: next.tokenHash, ...meta });
      if (result.status === 'reused') {
        throw signInAgain('REFRESH_TOKEN_REUSED', 'This session was ended for safety. Please sign in again');
      }
      if (result.status === 'disabled') {
        throw new HttpError(403, 'This account has been disabled', { code: 'ACCOUNT_DISABLED' });
      }
      if (result.status !== 'rotated') throw signInAgain('INVALID_REFRESH_TOKEN', 'Invalid or expired session');

      // Signed from the current row, so a new role or cinema applies at once.
      const { accessToken, expiresIn } = await signAccessToken(result.user, tokenOptions);
      return {
        body: { access_token: accessToken, token_type: 'Bearer', expires_in: expiresIn, user: toPublicUser(result.user) },
        refreshToken: next.token,
      };
    },

    async logout(token) {
      if (isRefreshToken(token)) await store.revokeSession(hashToken(token));
    },

    async register({ email, password, full_name: fullName, phone }) {
      const { token, tokenHash } = createVerificationToken();
      const passwordHash = await hashPassword(password);
      const user = await store.createCustomer({ email, passwordHash, fullName, phone }, tokenHash);
      if (!user) throw new HttpError(409, 'This email is already registered', { code: 'EMAIL_TAKEN' });
      return { user: toPublicUser(user), verification_email_sent: await trySendVerification(user, token) };
    },

    async verifyEmail({ token }) {
      if (!await store.verifyEmail(hashToken(token))) {
        throw new HttpError(400, 'This verification link is invalid or has expired', { code: 'INVALID_VERIFICATION_TOKEN' });
      }
      return { message: 'Email verified' };
    },

    // Same answer whether or not the account exists. The email is sent in the
    // background so that response time does not reveal it either.
    async resendVerification({ email }) {
      const { token, tokenHash } = createVerificationToken();
      const user = await store.renewVerificationToken(email, tokenHash);
      if (user) void trySendVerification(user, token);
      return { message: 'If this account still needs verification, a new email is on its way' };
    },

    async login({ email, password }) {
      const user = await store.findUserByEmail(email);
      const now = clock();
      // A locked account is refused before the password is even checked,
      // so guessing cannot continue during the lock.
      if (user?.locked_until && new Date(user.locked_until).getTime() > now) {
        throw accountLocked(user.locked_until, now);
      }

      // Always run bcrypt, even for unknown emails, so timing reveals nothing.
      const valid = await verifyPassword(password, user?.password_hash ?? null);
      if (!user) throw invalidCredentials();
      if (!valid) {
        // An earlier, expired lock may still be stored, so compare with now.
        const lockedUntil = await store.recordFailedLogin(user.id);
        const afterUpdate = clock();
        if (lockedUntil && new Date(lockedUntil).getTime() > afterUpdate) throw accountLocked(lockedUntil, afterUpdate);
        throw invalidCredentials();
      }

      // Only told after the right password, so these do not leak account state.
      if (user.disabled_at) {
        throw new HttpError(403, 'This account has been disabled', { code: 'ACCOUNT_DISABLED' });
      }
      if (!user.email_verified_at) {
        throw new HttpError(403, 'Please verify your email before signing in', { code: 'EMAIL_NOT_VERIFIED' });
      }

      await store.resetFailedLogins(user.id);
      const { accessToken, expiresIn } = await signAccessToken(user, tokenOptions);
      return { access_token: accessToken, token_type: 'Bearer', expires_in: expiresIn, user: toPublicUser(user) };
    },

    // The signed-in user, read fresh from the database: a token stays valid for
    // up to 15 minutes, but a deleted or disabled account is refused right away.
    async currentUser(id) {
      const user = await store.findUserById(id);
      if (!user) {
        throw new HttpError(401, 'Invalid access token', { code: 'INVALID_TOKEN', headers: { 'WWW-Authenticate': 'Bearer' } });
      }
      if (user.disabled_at) {
        throw new HttpError(403, 'This account has been disabled', { code: 'ACCOUNT_DISABLED' });
      }
      return toPublicUser(user);
    },
  };
}
