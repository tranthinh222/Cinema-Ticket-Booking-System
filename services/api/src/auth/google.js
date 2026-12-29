import { createRemoteJWKSet, jwtVerify } from 'jose';
import { HttpError } from '../errors/httpError.js';

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export async function verifyGoogleIdToken(credential, clientId, keys = googleKeys) {
  try {
    const { payload } = await jwtVerify(credential, keys, {
      audience: clientId,
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      algorithms: ['RS256'],
    });
    if (typeof payload.sub !== 'string' || !payload.sub || payload.email_verified !== true
      || typeof payload.email !== 'string') {
      throw new Error('Missing verified Google identity');
    }
    return payload;
  } catch {
    throw new HttpError(401, 'Invalid Google ID token', { code: 'INVALID_GOOGLE_TOKEN' });
  }
}
