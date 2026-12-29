# Auth API: registration, sign-in, sessions and route protection

Customer registration with email verification, password reset by email, sign-in with refresh token sessions for the four roles (`customer`, `staff`, `manager`, `admin`) and the two middlewares every protected endpoint uses. Guests have no account.

Source: `services/api/src/auth/`, `services/api/src/middlewares/authenticate.js`, `services/api/src/middlewares/authorize.js`.

## Configuration

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `JWT_ACCESS_SECRET` | yes | none | HS256 signing key, at least 32 bytes. The API refuses to start without it. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `NOTIFICATION_API_KEY` | yes | none | Shared key sent to the notification service, at least 16 characters. The API refuses to start without it. |
| `NOTIFICATION_SERVICE_URL` | no | `http://localhost:3002` | Set by Docker Compose |
| `CLIENT_ORIGIN` | no | `http://localhost:5173` | Public client URL used in the verification and password reset links |
| `CORS_ORIGINS` | no | `CLIENT_ORIGIN` | Comma-separated browser origins allowed to call the API with cookies. `*` is refused. |
| `JWT_ISSUER` | no | `cinema-api` | `iss` claim |
| `JWT_AUDIENCE` | no | `cinema-client` | `aud` claim |

With Docker Compose, add `JWT_ACCESS_SECRET` to the root `.env` (see `.env.example`).

## Endpoints

### `POST /api/auth/register`

```json
{ "email": "customer@example.com", "password": "Cinema@123", "full_name": "Nguyễn Văn A", "phone": "0900000001" }
```

`password` is 8 characters to 72 bytes, `full_name` 1 to 100 characters, `phone` is optional (10 digits starting with 0). The account is always a `customer`; a `role` field is refused.

Returns `201` with `{ "user": { ... }, "verification_email_sent": true }`. The flag is `false` when the notification service could not send the email: the account exists, so offer a resend.

### `POST /api/auth/verify-email`

Body `{ "token": "<token from the link>" }`. Returns `200`, also when the link of an already verified account is opened again. The link is `<CLIENT_ORIGIN>/verify-email?token=...` and is valid for 24 hours. Only the SHA-256 hash of the token is stored, in `user_tokens`.

### `POST /api/auth/resend-verification`

Body `{ "email": "..." }`. Always returns `202`, so it does not reveal which emails are registered. A new link replaces the previous one, with at most one email per account per minute.

### `POST /api/auth/forgot-password`

Body `{ "email": "..." }`. Always returns `202` with the same message, and the email is sent in the background, so neither the answer nor its timing reveals which emails are registered. Any role can ask, but disabled accounts get no email. The link is `<CLIENT_ORIGIN>/reset-password?token=...`, valid for 30 minutes and usable once; a new request replaces the previous link, with at most one email per account per minute. Only the SHA-256 hash of the token is stored, in `user_tokens` with type `reset_password`.

### `POST /api/auth/reset-password`

Body `{ "token": "<token from the link>", "password": "<new password>" }`. The password follows the sign-up rules (8 characters to 72 bytes, printable keyboard characters). Returns `200` and, in one transaction: stores the new bcrypt hash, marks the token used, revokes every refresh token of the account (signs out all devices), clears the failed sign-in counter and lock, and marks an unverified email as verified, because opening the link proves the address. An unknown, used or expired token, or a disabled account, returns `400 INVALID_RESET_TOKEN`. Both endpoints share the auth rate limit.

### `POST /api/auth/login`

```json
{ "email": "admin@cinema.local", "password": "Cinema@123" }
```

Returns `200`:

```json
{
  "access_token": "<JWT>",
  "token_type": "Bearer",
  "expires_in": 900,
  "user": {
    "id": 1, "email": "admin@cinema.local", "full_name": "Quản trị viên mẫu", "phone": null,
    "role": "admin", "cinema_id": null, "email_verified": true
  }
}
```

The access token is valid for 15 minutes. The client keeps it in memory only (not in `localStorage`) and sends it as `Authorization: Bearer <token>`.

Sign-in also sets the refresh token cookie: `refresh_token`, `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`, valid 7 days. Scripts cannot read it, and the browser only sends it to `/api/auth/refresh` and `/api/auth/logout`. Browsers accept `Secure` cookies from `http://localhost`. The client must send the request with `credentials: 'include'`.

### `POST /api/auth/refresh`

No body. Needs the cookie and an `Origin` header listed in `CORS_ORIGINS`. Returns the same body as sign-in and a new cookie. Each refresh token works once:

- The used token is revoked and replaced by a new one of the same family (one family per sign-in).
- Sending a revoked token again means it was copied. The whole family is revoked, so that sign-in ends on every device that shared it (`401 REFRESH_TOKEN_REUSED`). Other sign-ins of the user are not affected.
- The access token is signed from the current user row, so a role change applies at the next refresh.

Send one refresh at a time per browser: two parallel requests with the same cookie look like reuse. The client does this with a Web Lock.

### `POST /api/auth/logout`

No body. Needs an allowed `Origin`. Revokes the family of the cookie, clears it and returns `204`, also without a valid cookie.

### Cross-site requests

The refresh cookie is `SameSite=Strict`, so the SPA and the API must be on the same site: `localhost:5173` and `localhost:3000` are, a Vercel and a Render domain are not. In production, serve the API under the SPA domain (a Vercel rewrite of `/api`). CORS only allows the origins in `CORS_ORIGINS`, with credentials, never `*`.

### `GET /api/auth/me`

Requires a bearer token. Returns the `user` object above, read fresh from the database. The client uses it to restore the session.

Every auth response has `Cache-Control: no-store`.

Profile edits, password changes and user administration are in [users-api.md](users-api.md).

## Errors

Errors are `{ "error": "<message>", "code": "<CODE>" }`. The client should branch on `code`, not on the message.

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR`, `INVALID_JSON` | Invalid body (bad email, empty password, unknown fields) |
| 400 | `INVALID_VERIFICATION_TOKEN` | Unknown, replaced or expired verification link |
| 409 | `EMAIL_TAKEN` | The email is already registered |
| 401 | `INVALID_CREDENTIALS` | Wrong email or password. The same answer for both, so emails cannot be enumerated. |
| 401 | `AUTH_REQUIRED` | No `Authorization` header |
| 401 | `INVALID_TOKEN` | Malformed, tampered or forged token, wrong `iss`/`aud`, `alg: none`, or a missing user when `/api/auth/me` checks the database |
| 401 | `TOKEN_EXPIRED` | Token older than 15 minutes: refresh, or sign in again |
| 401 | `REFRESH_TOKEN_MISSING`, `INVALID_REFRESH_TOKEN` | No refresh cookie, or an unknown or expired one: sign in again |
| 401 | `REFRESH_TOKEN_REUSED` | A refresh token was used twice: this sign-in was ended on all devices |
| 403 | `ORIGIN_NOT_ALLOWED` | `/refresh` or `/logout` called without an allowed `Origin` header |
| 403 | `EMAIL_NOT_VERIFIED` | Right password, but the email is not verified yet |
| 403 | `ACCOUNT_DISABLED` | Right password, but an admin disabled the account |
| 403 | `FORBIDDEN` | Signed in, but the role is not allowed |
| 423 | `ACCOUNT_LOCKED` | 5 wrong passwords in a row lock the account for 15 minutes. `Retry-After` gives the seconds left. |

401 responses carry `WWW-Authenticate: Bearer`.

## Protecting a route

```js
import { authenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';

router.post('/cinemas', authenticate, authorize('admin'), validate({ body }), handler);
router.get('/bookings/mine', authenticate, authorize('customer'), handler);
```

- `authenticate` verifies the token and sets `req.user = { id, role, cinema_id }`. `cinema_id` is set for `staff` and `manager` and `null` otherwise.
- `authorize(...roles)` must come after `authenticate`. An unknown role name throws when the route is built, so typos fail fast.
- Put both before `validate`, so an anonymous caller gets 401/403 rather than validation details.
- Use `scopeToCinema` after role and input checks for cinema-scoped staff and manager routes. Resolve the resource's cinema in the database, and apply the scope to list counts and resource queries. Customer routes must enforce ownership and return 404 for other people's resources. See the [endpoint audit and scope integration guide](cinema-scope-authorization.md).
- Mark protected operations in OpenAPI with `security: [{ bearerAuth: [] }]` so Swagger UI sends the token.

Cinema, room, seat, ticket price and combo writes already use `authenticate` + `authorize('admin')`. See `adminWriteAccess` in `services/api/src/app.js`.

## Demo accounts

Created by `npm run seed:run -w @cinema/api`. Password: `Cinema@123` (or `SEED_USER_PASSWORD`).

| Email | Role | Sign-in |
| --- | --- | --- |
| `admin@cinema.local` | admin | works |
| `manager.saomai@cinema.local` | manager (demo cinema) | works |
| `staff.saomai@cinema.local` | staff (demo cinema) | works |
| `customer@cinema.local` | customer | works |
| `customer.unverified@cinema.local` | customer | `403 EMAIL_NOT_VERIFIED` |

## Tests

```bash
npm test -w @cinema/api
# Against a local PostgreSQL (a throwaway schema, rolled back afterwards):
AUTH_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/cinema_test npm test -w @cinema/api
```

The tests cover the spec 3.1 JWT checks: a tampered payload, an expired token and `alg: none` all get 401.

`npm run test:security -w @cinema/api` runs the security suite for JWT, refresh tokens, CSRF and CORS. The attacks and results are listed in [Security testing](auth-security-testing.md).

`npm run test:auth -w @cinema/api` runs the Auth and Users suites. The HTTP integration tests and the status codes they check are listed in [integration tests](api-integration-testing.md#auth-and-users).
