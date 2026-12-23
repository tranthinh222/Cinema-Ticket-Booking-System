import { HttpError } from '../errors/httpError.js';

// Small per-process guard for the public lookup and cancellation endpoints.
export function createGuestBookingRateLimit({ now = Date.now, windowMs = 60_000, limit = 5 } = {}) {
  const byIp = new Map();
  const byCode = new Map();

  function bucket(map, key, current) {
    const value = map.get(key);
    if (value && value.expires > current) return value;
    const fresh = { count: 0, expires: current + windowMs };
    map.set(key, fresh);
    return fresh;
  }

  return (req, res, next) => {
    const current = now();
    const ip = bucket(byIp, req.ip || req.socket.remoteAddress, current);
    const code = bucket(byCode, String(req.params.code).toUpperCase(), current);
    if (ip.count >= limit || code.count >= limit) {
      const retryAfter = Math.max(1, Math.ceil((Math.max(ip.count >= limit ? ip.expires : 0, code.count >= limit ? code.expires : 0) - current) / 1000));
      return next(new HttpError(429, 'Vui lòng thử lại sau ít phút.', {
        code: 'GUEST_BOOKING_RATE_LIMIT', headers: { 'Retry-After': String(retryAfter) },
      }));
    }
    ip.count += 1;
    code.count += 1;
    // Expired keys are pruned when the cache grows; live keys remain rate-limited.
    if (byIp.size + byCode.size > 10_000) {
      for (const map of [byIp, byCode]) {
        for (const [key, value] of map) if (value.expires <= current) map.delete(key);
      }
    }
    return next();
  };
}
