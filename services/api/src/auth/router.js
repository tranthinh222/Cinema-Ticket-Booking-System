import { Router } from 'express';
import { z } from 'zod';
import cookieParser from 'cookie-parser';
import { getHttpConfig } from '../config/env.js';
import { HttpError } from '../errors/httpError.js';
import { createAuthenticate } from '../middlewares/authenticate.js';
import { requireTrustedOrigin } from '../middlewares/requireTrustedOrigin.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import {
  forgotPasswordBody, googleLoginBody, loginBody, loginResponseSchema, messageResponseSchema, publicUserSchema,
  registerBody, registerResponseSchema, resendVerificationBody, resetPasswordBody, verifyEmailBody,
} from './schemas.js';
import { REFRESH_COOKIE, refreshCookieMaxAge, refreshCookieOptions } from './refreshTokens.js';
import { createAuthService } from './service.js';
import { createAuthStore } from './store.js';

const authErrorSchema = z.object({ error: z.string(), code: z.string() });

// Responses carry tokens and personal data: never cache them (spec 3.1).
function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

export function createAuthModule(database, { store = createAuthStore(database), tokenOptions, sendVerificationEmail,
  sendPasswordResetEmail, googleClientId, verifyGoogleToken,
  allowedOrigins = getHttpConfig().allowedOrigins,
} = {}) {
  const service = createAuthService({
    store, tokenOptions, sendVerificationEmail, sendPasswordResetEmail, googleClientId, verifyGoogleToken,
  });
  const router = Router();
  router.use(noStore);
  router.use(cookieParser());
  const sessionMeta = (req) => ({ userAgent: req.get('user-agent'), ip: req.ip });
  const setRefreshCookie = (res, token) => res.cookie(REFRESH_COOKIE, token, { ...refreshCookieOptions, maxAge: refreshCookieMaxAge });

  router.post('/register', validate({ body: registerBody }), async (req, res) => {
    res.status(201).json(await service.register(res.locals.validated.body));
  });

  router.post('/verify-email', validate({ body: verifyEmailBody }), async (req, res) => {
    res.json(await service.verifyEmail(res.locals.validated.body));
  });

  router.post('/resend-verification', validate({ body: resendVerificationBody }), async (req, res) => {
    res.status(202).json(await service.resendVerification(res.locals.validated.body));
  });

  router.post('/forgot-password', validate({ body: forgotPasswordBody }), async (req, res) => {
    res.status(202).json(await service.forgotPassword(res.locals.validated.body));
  });

  router.post('/reset-password', validate({ body: resetPasswordBody }), async (req, res) => {
    res.json(await service.resetPassword(res.locals.validated.body));
  });

  router.post('/login', validate({ body: loginBody }), async (req, res) => {
    const body = await service.login(res.locals.validated.body);
    setRefreshCookie(res, await service.startSession(body.user.id, sessionMeta(req)));
    res.json(body);
  });

  router.post('/google', validate({ body: googleLoginBody }), async (req, res) => {
    const body = await service.loginWithGoogle(res.locals.validated.body);
    setRefreshCookie(res, await service.startSession(body.user.id, sessionMeta(req)));
    res.json(body);
  });

  const trustedOrigin = requireTrustedOrigin(allowedOrigins);
  const clearRefreshCookie = (res) => res.clearCookie(REFRESH_COOKIE, refreshCookieOptions);

  router.post('/refresh', trustedOrigin, async (req, res) => {
    try {
      const { body, refreshToken } = await service.refresh(req.cookies[REFRESH_COOKIE], sessionMeta(req));
      setRefreshCookie(res, refreshToken);
      res.json(body);
    } catch (error) {
      // A refused session cannot be used again: let the browser drop the cookie.
      if (error instanceof HttpError) clearRefreshCookie(res);
      throw error;
    }
  });

  // Always succeeds, so that signing out works even with an unknown or expired cookie.
  router.post('/logout', trustedOrigin, async (req, res) => {
    await service.logout(req.cookies[REFRESH_COOKIE]);
    clearRefreshCookie(res);
    res.status(204).end();
  });

  router.get('/me', createAuthenticate(tokenOptions), async (req, res) => {
    res.json(await service.currentUser(req.user.id));
  });

  const documentation = [(registry, shared) => {
    const authError = authErrorSchema.meta({ id: 'AuthError' });
    registry.registerComponent('securitySchemes', 'bearerAuth', {
      type: 'http', scheme: 'bearer', bearerFormat: 'JWT',
      description: 'Access token from POST /api/auth/login or /api/auth/google, valid for 15 minutes',
    });
    const message = messageResponseSchema.meta({ id: 'MessageResponse' });
    const jsonBody = (schema) => ({ body: { required: true, content: { 'application/json': { schema } } } });
    const invalidRequest = jsonResponse('Invalid request', z.union([shared.validationError, shared.invalidJson]));
    registry.registerPath({
      method: 'post',
      path: '/api/auth/register',
      tags: ['Auth'],
      summary: 'Register a customer account',
      description: 'Creates an unverified customer and emails a verification link valid for 24 hours. '
        + 'Signing in is refused until the email is verified.',
      request: jsonBody(registerBody),
      responses: {
        201: jsonResponse('Account created', registerResponseSchema.meta({ id: 'RegisterResponse' })),
        400: invalidRequest,
        409: jsonResponse('Email already registered (EMAIL_TAKEN)', authError),
      },
    });
    registry.registerPath({
      method: 'post',
      path: '/api/auth/verify-email',
      tags: ['Auth'],
      summary: 'Verify an email address with the token from the link',
      request: jsonBody(verifyEmailBody),
      responses: {
        200: jsonResponse('Email verified', message),
        400: jsonResponse('Invalid request, or unknown, replaced or expired token (INVALID_VERIFICATION_TOKEN)',
          z.union([shared.validationError, shared.invalidJson, authError])),
      },
    });
    registry.registerPath({
      method: 'post',
      path: '/api/auth/resend-verification',
      tags: ['Auth'],
      summary: 'Request a new verification email',
      description: 'Always answers 202, so it does not reveal which emails are registered. '
        + 'At most one email per account per minute; a new link replaces the previous one.',
      request: jsonBody(resendVerificationBody),
      responses: { 202: jsonResponse('Request accepted', message), 400: invalidRequest },
    });
    registry.registerPath({
      method: 'post',
      path: '/api/auth/forgot-password',
      tags: ['Auth'],
      summary: 'Request a password reset email',
      description: 'Always answers 202, so it does not reveal which emails are registered. '
        + 'The link is valid for 30 minutes and works once; a new request replaces the previous link. '
        + 'At most one email per account per minute.',
      request: jsonBody(forgotPasswordBody),
      responses: { 202: jsonResponse('Request accepted', message), 400: invalidRequest },
    });
    registry.registerPath({
      method: 'post',
      path: '/api/auth/reset-password',
      tags: ['Auth'],
      summary: 'Set a new password with the token from the reset link',
      description: 'Sets the new password, signs out every session of the account and lifts a sign-in lock.',
      request: jsonBody(resetPasswordBody),
      responses: {
        200: jsonResponse('Password updated', message),
        400: jsonResponse('Invalid request, or unknown, used or expired token (INVALID_RESET_TOKEN)',
          z.union([shared.validationError, shared.invalidJson, authError])),
      },
    });
    registry.registerPath({
      method: 'post',
      path: '/api/auth/login',
      tags: ['Auth'],
      summary: 'Sign in with email and password',
      description: 'Returns a 15-minute access token to send as `Authorization: Bearer <token>`, '
        + 'and sets the HttpOnly refresh token cookie (7 days). '
        + 'Five wrong passwords in a row lock the account for 15 minutes.',
      request: { body: { required: true, content: { 'application/json': { schema: loginBody } } } },
      responses: {
        200: jsonResponse('Signed in', loginResponseSchema.meta({ id: 'LoginResponse' })),
        400: jsonResponse('Invalid request', z.union([shared.validationError, shared.invalidJson])),
        401: jsonResponse('Wrong email or password (INVALID_CREDENTIALS)', authError),
        403: jsonResponse('Account disabled (ACCOUNT_DISABLED) or email not verified (EMAIL_NOT_VERIFIED)', authError),
        423: jsonResponse('Account temporarily locked (ACCOUNT_LOCKED), see Retry-After', authError),
      },
    });
    registry.registerPath({
      method: 'post',
      path: '/api/auth/google',
      tags: ['Auth'],
      summary: 'Sign in a customer with a Google ID token',
      description: 'Verifies the Google ID token on the server, then returns the same access token '
        + 'and HttpOnly refresh cookie as password sign-in.',
      request: jsonBody(googleLoginBody),
      responses: {
        200: jsonResponse('Signed in', loginResponseSchema),
        400: invalidRequest,
        401: jsonResponse('Invalid Google token or account mismatch', authError),
        403: jsonResponse('Account disabled or not a customer', authError),
        503: jsonResponse('Google sign-in not configured', authError),
      },
    });
    registry.registerComponent('securitySchemes', 'refreshCookie', {
      type: 'apiKey', in: 'cookie', name: REFRESH_COOKIE,
      description: 'HttpOnly refresh token cookie set by password or Google sign-in, sent only to /api/auth',
    });
    const cookieOrigin = 'Request from an origin that is not allowed (ORIGIN_NOT_ALLOWED)';
    registry.registerPath({
      method: 'post',
      path: '/api/auth/refresh',
      tags: ['Auth'],
      summary: 'Get a new access token with the refresh cookie',
      description: 'Rotates the refresh token: the cookie is replaced and the old value stops working. '
        + 'Sending an old value again ends every session of that sign-in. Requires an allowed Origin header.',
      security: [{ refreshCookie: [] }],
      responses: {
        200: jsonResponse('New access token and a new refresh cookie', loginResponseSchema),
        401: jsonResponse('No cookie (REFRESH_TOKEN_MISSING), unknown or expired (INVALID_REFRESH_TOKEN), '
          + 'or already used (REFRESH_TOKEN_REUSED)', authError),
        403: jsonResponse(`${cookieOrigin}, or account disabled (ACCOUNT_DISABLED)`, authError),
      },
    });
    registry.registerPath({
      method: 'post',
      path: '/api/auth/logout',
      tags: ['Auth'],
      summary: 'Sign out this session',
      description: 'Revokes the refresh tokens of this sign-in and clears the cookie. Requires an allowed Origin header.',
      security: [{ refreshCookie: [] }],
      responses: { 204: { description: 'Signed out' }, 403: jsonResponse(cookieOrigin, authError) },
    });
    registry.registerPath({
      method: 'get',
      path: '/api/auth/me',
      tags: ['Auth'],
      summary: 'Get the signed-in user',
      security: [{ bearerAuth: [] }],
      responses: {
        200: jsonResponse('Signed-in user', publicUserSchema.meta({ id: 'PublicUser' })),
        401: jsonResponse('Missing, invalid or expired token (AUTH_REQUIRED, INVALID_TOKEN, TOKEN_EXPIRED)', authError),
        403: jsonResponse('Account disabled (ACCOUNT_DISABLED)', authError),
      },
    });
  }];

  return { router, documentation };
}
