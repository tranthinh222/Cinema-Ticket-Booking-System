# Security testing: JWT, refresh token, CSRF and CORS

This report covers the spec 3.1 checks for authentication and sessions. Each threat in the
tables below is tested by an automated test. The tests send real HTTP requests to the
Express app, and the refresh token attacks also run against PostgreSQL.

## Running the suite

```bash
# Unit and HTTP tests only (PostgreSQL tests are skipped)
npm run test:security -w @cinema/api

# Including the PostgreSQL tests (each one uses a throwaway schema)
AUTH_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/cinema_test \
  npm run test:security -w @cinema/api
```

In CI (`CI=true`) the PostgreSQL tests use `DATABASE_URL`, so `npm test` already runs them.

Result on 26/12/2026, Node.js 24 and PostgreSQL 17: **45 tests, 45 passed, 0 skipped**.
23 of them are the `security-*` files added for this report. The rest are the existing auth
unit tests listed in the `test:security` script.

## Defences under test

| Layer | Defence | Code |
|---|---|---|
| Access token | HS256 JWT, 15 minutes. `iss`, `aud`, `exp` and the algorithm are checked. Sent as `Authorization: Bearer` only. Kept in memory by the SPA | `src/auth/tokens.js`, `src/middlewares/authenticate.js` |
| Refresh token | 256-bit random value in an `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` cookie, 7 days. Only its SHA-256 hash is stored. Each use rotates it. Reusing an old value revokes the whole family | `src/auth/refreshTokens.js`, `src/auth/store.js` |
| CSRF | `/refresh` and `/logout` need an `Origin` from `CORS_ORIGINS`. Every other endpoint reads JSON bodies and bearer tokens only, which a cross-site page cannot send without a preflight | `src/middlewares/requireTrustedOrigin.js` |
| CORS | Allowlist from `CORS_ORIGINS` with credentials, never `*` | `src/app.js` |

## JWT

File: `test/security-jwt.test.js`. The test reads the OpenAPI document and finds every
route that uses the bearer scheme (26 routes). It sends each forged token below to every one
of those routes, 208 requests in total. The database is replaced by a stub that fails if
anything touches it.

| Attack | Expected | Result |
|---|---|---|
| `alg: none` token claiming admin | 401 `INVALID_TOKEN` | Pass |
| Admin token signed with the attacker's own key | 401 `INVALID_TOKEN` | Pass |
| Token signed with HS512 instead of HS256 | 401 `INVALID_TOKEN` | Pass |
| Expired token | 401 `TOKEN_EXPIRED` | Pass |
| Token for another issuer or audience | 401 `INVALID_TOKEN` | Pass |
| Customer token whose payload was edited to `role: admin` | 401 `INVALID_TOKEN` | Pass |
| Token with the signature removed | 401 `INVALID_TOKEN` | Pass |
| Any of the above reaching the database | Never | Pass, the stub was not called |
| Control: a real admin token on the same routes | Not 401 | Pass |

File: `test/security-token-transport.test.js`.

| Attack | Expected | Result |
|---|---|---|
| Valid token sent in a cookie, the query string, the body or an `X-Access-Token` header | 401 `AUTH_REQUIRED`, the token is ignored | Pass |
| `Basic`/`Token` schemes, missing space, two tokens, quoted token | 401 `INVALID_TOKEN` | Pass |
| Error response echoing the token or saying which check failed | Never, always `{ error, code }` | Pass |

## Refresh token

File: `test/security-refresh.integration.test.js` (PostgreSQL). The unit tests in
`auth-refresh*.test.js` cover rotation, expiry and disabled accounts.

| Attack or property | Expected | Result |
|---|---|---|
| Script reading the cookie, or the cookie being sent to other paths or sites | Cookie is `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`, `Max-Age=604800` | Pass |
| Database leak | Only the SHA-256 hash is stored, never the cookie value | Pass |
| Stolen cookie used after the victim refreshed | 401 `REFRESH_TOKEN_REUSED`, family revoked, no cookie for the attacker. The victim must sign in again | Pass |
| Attacker refreshes first, then the victim uses the old cookie | Reuse detected. The attacker's new cookie dies too | Pass |
| Two parallel refreshes with the same cookie | Exactly one 200 and one 401 `REFRESH_TOKEN_REUSED`, thanks to the row lock (`FOR UPDATE`). Tested 6 times in a row | Pass |
| Refresh after logout | 401 | Pass |
| Responses being cached | `Cache-Control: no-store` | Pass |

## CSRF

File: `test/security-csrf.test.js`.

| Attack | Expected | Result |
|---|---|---|
| `/refresh` or `/logout` from another site, a look-alike subdomain, the parent domain, plain `http`, another port, a trailing slash, `Origin: null`, a `Referer` without `Origin`, or no `Origin` | 403 `ORIGIN_NOT_ALLOWED`, no `Set-Cookie`, session untouched | Pass |
| The same with form or text/plain bodies, or `X-HTTP-Method-Override` | 403 | Pass |
| `GET`/`HEAD` on `/refresh` or `/logout` | 404, no cookie | Pass |
| Cross-site form, multipart or text/plain post to login, register, email verification, seat holds, bookings or guest cancellation (a login CSRF attempt included) | 400, no cookie set, nothing read or written | Pass |
| Cross-site post with only the cookie to bearer routes (check-in, showtimes) | 401 `AUTH_REQUIRED` | Pass |
| Control: listed origins | Pass the check and reach the session step | Pass |

## CORS

File: `test/security-cors.test.js`, plus `test/cors.test.js`.

| Check | Expected | Result |
|---|---|---|
| Preflight from the listed origin | 204 with `Access-Control-Allow-Origin` set to that origin, credentials allowed, `Authorization` allowed, `Vary: Origin` | Pass |
| Preflight from another site, a look-alike subdomain, plain `http` or `null` | No `Access-Control-Allow-Origin`, so the browser refuses | Pass |
| Normal and error responses (401, 403, 404) to other origins | Not readable (no `Access-Control-Allow-Origin`) | Pass |
| Wildcard `*` on any response | Never | Pass |
| Error responses to the listed origin | Readable, so the SPA can show the error | Pass |

## Accepted risks and notes

- **Access tokens are stateless.** After logout, a disabled account or a role change, an
  access token already issued keeps working until it expires, at most 15 minutes later. The
  refresh token is revoked at once, and `/api/auth/me` checks the account on every call. The
  short lifetime and keeping the token in memory (not `localStorage`) limit the impact.
- **Parallel refreshes count as reuse.** If two tabs refresh with the same cookie at the same
  moment, the user is signed out. This is the safe choice, since a real reuse looks the same.
- **Preflight headers for foreign origins.** The `cors` package still sends
  `Access-Control-Allow-Methods`/`-Headers` to unlisted origins. Without
  `Access-Control-Allow-Origin` the browser rejects the preflight anyway.
- **Bearer scheme is case-sensitive.** `bearer <token>` is refused. This is stricter than
  RFC 7235, and the SPA always sends `Bearer`.
- **Login has no `Origin` check.** It is not needed: login accepts only JSON, which a
  cross-site page cannot send without a preflight, so login CSRF is blocked (tested above).
- The production layout (Vercel rewrite of `/api` so the SPA and API share a site) is
  described in [Auth API](auth-api.md#cross-site-requests).
