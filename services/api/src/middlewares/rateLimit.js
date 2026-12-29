import { HttpError } from '../errors/httpError.js';

// Fixed-window rate limiter kept in memory (no extra dependency).
// Good enough for one API instance (Render free tier). Several instances
// behind a load balancer would need a shared store such as Redis.
//
//   app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60_000, max: 40 }));
//
// Every response carries RateLimit-Limit / RateLimit-Remaining / RateLimit-Reset.
// When the limit is exceeded the error handler sends
//   429 { error, code } with a Retry-After header (seconds).
export function rateLimit({
  windowMs = 60_000,
  max = 100,
  code = 'RATE_LIMITED',
  message = 'Too many requests, please try again later',
  keyGenerator = (req) => req.ip ?? req.socket?.remoteAddress ?? 'unknown',
  now = Date.now,
  maxKeys = 50_000,
} = {}) {
  for (const [name, value] of Object.entries({ windowMs, max, maxKeys })) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new TypeError(`rateLimit ${name} must be a positive integer: ${value}`);
    }
  }
  if (typeof keyGenerator !== 'function') throw new TypeError('keyGenerator must be a function');

  const hits = new Map();
  let nextSweep = now() + windowMs;

  function sweep(time) {
    for (const [key, entry] of hits) {
      if (entry.resetAt <= time) hits.delete(key);
    }
    nextSweep = time + windowMs;
  }

  return function limitRequests(req, res, next) {
    const time = now();
    if (time >= nextSweep) sweep(time);

    const key = String(keyGenerator(req));
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= time) {
      if (!entry && hits.size >= maxKeys) {
        sweep(time);
        // Still full (many distinct clients): forget the oldest key so memory stays bounded.
        if (hits.size >= maxKeys) hits.delete(hits.keys().next().value);
      }
      entry = { count: 0, resetAt: time + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - time) / 1000));
    res.set({
      'RateLimit-Limit': String(max),
      'RateLimit-Remaining': String(Math.max(0, max - entry.count)),
      'RateLimit-Reset': String(resetSeconds),
    });

    if (entry.count > max) {
      throw new HttpError(429, message, { code, headers: { 'Retry-After': String(resetSeconds) } });
    }
    next();
  };
}

// Default policies (requests per window per client IP).
// Note: /api/guest-bookings/:code already mounts its own per-IP+code limiter (5 req/min).
export const defaultRateLimits = Object.freeze({
  // Every /api request.
  global: Object.freeze({ windowMs: 60_000, max: 300 }),
  // Login / register / verification: slows down password guessing and e-mail spam.
  auth: Object.freeze({ windowMs: 15 * 60_000, max: 40 }),
  // Seat holds: stops one client from locking a whole room again and again.
  holds: Object.freeze({ windowMs: 60_000, max: 30 }),
  // Ticket check-in at the door: staff scan quickly, but still bounded.
  checkIn: Object.freeze({ windowMs: 60_000, max: 120 }),
});

const envNames = {
  global: 'RATE_LIMIT_GLOBAL_MAX',
  auth: 'RATE_LIMIT_AUTH_MAX',
  holds: 'RATE_LIMIT_HOLDS_MAX',
  checkIn: 'RATE_LIMIT_CHECK_IN_MAX',
};


export function rateLimitsFromEnv(env = process.env) {
  if (env.NODE_ENV === 'test' || env.RATE_LIMIT_DISABLED === 'true') return null;
  const limits = {};
  for (const [name, policy] of Object.entries(defaultRateLimits)) {
    const override = Number(env[envNames[name]]);
    limits[name] = Number.isSafeInteger(override) && override > 0 ? { ...policy, max: override } : { ...policy };
  }
  return limits;
}

export function applyRateLimits(app, limits) {
  if (!limits) return;
  if (limits.global) {
    app.use('/api', rateLimit({ ...limits.global, code: 'RATE_LIMITED' }));
  }
  if (limits.auth) {
    const authLimiter = rateLimit({
      ...limits.auth,
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many authentication attempts, please try again later',
    });
    app.use([
      '/api/auth/login', '/api/auth/google', '/api/auth/register', '/api/auth/verify-email',
      '/api/auth/resend-verification', '/api/auth/forgot-password', '/api/auth/reset-password',
    ], authLimiter);
  }
  if (limits.holds) {
    app.post('/api/showtimes/:id/holds', rateLimit({
      ...limits.holds,
      code: 'HOLD_RATE_LIMITED',
      message: 'Too many seat hold requests, please try again later',
    }));
  }
  if (limits.checkIn) {
    app.use('/api/check-in', rateLimit({ ...limits.checkIn, code: 'CHECK_IN_RATE_LIMITED' }));
  }
}
