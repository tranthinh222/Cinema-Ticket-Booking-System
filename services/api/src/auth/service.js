import { HttpError } from '../errors/httpError.js';
import { verifyPassword } from './password.js';
import { toPublicUser } from './store.js';
import { signAccessToken } from './tokens.js';

// Same answer for an unknown email and a wrong password (no user enumeration).
const invalidCredentials = () => new HttpError(401, 'Invalid email or password', { code: 'INVALID_CREDENTIALS' });

export function createAuthService({ store, tokenOptions = {} }) {
  return {
    async login({ email, password }) {
      const user = await store.findUserByEmail(email);
      // Always run bcrypt, even for unknown emails, so timing reveals nothing.
      const valid = await verifyPassword(password, user?.password_hash ?? null);
      if (!user || !valid) throw invalidCredentials();

      // Only told after the right password, so these do not leak account state.
      if (user.disabled_at) {
        throw new HttpError(403, 'This account has been disabled', { code: 'ACCOUNT_DISABLED' });
      }
      if (!user.email_verified_at) {
        throw new HttpError(403, 'Please verify your email before signing in', { code: 'EMAIL_NOT_VERIFIED' });
      }

      const { accessToken, expiresIn } = await signAccessToken(user, tokenOptions);
      return { access_token: accessToken, token_type: 'Bearer', expires_in: expiresIn, user: toPublicUser(user) };
    },
  };
}
