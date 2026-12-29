# Core API (`@cinema/api`)

Core REST API for authentication, cinema setup, pricing, movie catalog, scheduling, seat holds, check-in, attendee lists, admin booking reads, guest booking lookup and cancellation, and sales reports. It uses Express 5, Knex with PostgreSQL 17, Zod validation, `pino-http` structured JSON logging, JWT authentication, and OpenAPI 3.1. Run `npm ci` at the repository root with Node.js 22 or newer.

## Place in the architecture

Core is the only service the browser calls. It calls Payment to open transactions and refunds (`X-API-Key`), receives Payment's HMAC-signed `payment.succeeded` webhook at `POST /api/webhooks/payment`, and calls Notification to send emails (`X-API-Key` plus an Ed25519 service token). It owns the `cinema_api` database. See the [architecture overview](../../docs/architecture.md).

## Module map

| Location | Responsibility |
| --- | --- |
| `src/app.js` and `src/server.js` | Route mounting, structured logging (`x-request-id`), rate limits, JSON size cap (`100kb`), access policies and process startup |
| `src/auth/`, `src/middlewares/` | Account operations, authentication, roles, cinema scope, rate limiting, validation and pagination |
| `src/cinema/`, `src/catalog/`, `src/movie-catalog/` | Cinemas, rooms, seats, ticket-price rules, combos, movies and genres |
| `src/showtimes/`, `src/seat-holds/` | Screening schedules, format filtering, automatic `started`/`completed` transitions, attendee lists, seat snapshots and temporary inventory claims |
| `src/bookings/`, `src/webhooks/` | Booking creation, server-side pricing, HMAC payment webhooks and QR ticket issuance |
| `src/admin-bookings/`, `src/customer-bookings/`, `src/guest-bookings/`, `src/check-in/`, `src/reports/` | Scoped booking reads, customer history, guest operations, QR check-in and sales totals |
| `src/assistant/` | Virtual assistant (extension): `POST /api/assistant/chat` answers questions about movies, showtimes, prices, combos and the cancellation policy with Google Gemini |
| `src/db/`, `src/openapi/`, `scripts/`, `test/` | Database migrations (including showtime/hold indexes), seed data, API documentation, benchmark script, Node tests |

The SPA calls Core through `/api`. Core owns `cinema_api` and uses the [Notification Service](../notification/README.md) for verification emails. The [Payment Service](../payment/README.md) owns a separate database. See the [database report](../../docs/database-design.md) for table definitions and cross-service identifiers, and the [Core API performance report](../../docs/api-performance.md) for OpenAPI excerpts, DoS limits, full-API N+1/index audit, and benchmark commands.

## Virtual assistant (extension)

`POST /api/assistant/chat` takes `{ "messages": [{ "role": "user" | "assistant", "content": "..." }] }` (1 to 10 messages, each at most 500 characters, the last one from the user) and returns `{ "reply": "..." }`. The SPA shows it as a floating chat button on customer pages; the panel is lazy-loaded.

- **Data sent to the model:** only public data, refreshed at most once a minute: now-showing and coming-soon movies, active cinemas, on-sale showtimes for the next 7 days with their booking paths, chain-wide ticket prices, active combos and the cancellation policy. No user, booking, phone or email data is sent.
- **Configuration:** `GEMINI_API_KEY` (server only, from Google AI Studio; never a `VITE_*` variable) and `GEMINI_MODEL` (one model or a comma-separated fallback list, default `gemini-3.5-flash-lite,gemini-flash-lite-latest`; a model that is missing, overloaded or timing out is skipped). Without a key the endpoint returns `503 ASSISTANT_UNAVAILABLE` and the rest of the API is unaffected. The key is sent only in the `x-goog-api-key` header.
- **Limits and errors:** 10 requests per minute per IP (`ASSISTANT_RATE_LIMIT_MAX`), 12-second timeout per model. Provider failures map to `502 ASSISTANT_UPSTREAM_ERROR`, `503 ASSISTANT_BUSY` (provider quota) or `504 ASSISTANT_TIMEOUT`; the provider's response body is never forwarded. Replies are plain text; the client turns only `/showtimes/{id}/seats` paths into links.
- **Tests:** `test/assistant.test.js` (mocked Gemini, validation, errors, rate limit, caching) and `test/assistant.integration.test.js` (facts from the seeded catalog, `ASSISTANT_TEST_DATABASE_URL` or `DATABASE_URL`).

## Run with Docker Compose

Copy the repository's `.env.example` to `.env` and set the required secrets. Then:

```bash
docker compose up -d --build api
docker compose ps
docker compose logs -f api
```

Compose starts PostgreSQL and automatically runs this service's migrations and demo seeds before starting the API. The default host URL is `http://localhost:3000`; `API_PORT` in the root `.env` changes the published port. See the [root README](../../README.md) for the full stack and demo accounts.

## Run on the host

Start PostgreSQL first. The repository's Compose setup can provide it:

```bash
docker compose up -d postgres
cp services/api/.env.example services/api/.env
npm run migrate:latest -w @cinema/api
npm run seed:run -w @cinema/api
npm run dev -w @cinema/api
```

Before running the npm commands, set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` in `services/api/.env` to the database you intend to use. When using Compose PostgreSQL from the host, use the published host port and the credentials from the root `.env`; the default database is `cinema_api`. Set `JWT_ACCESS_SECRET` to a value of at least 32 bytes and `NOTIFICATION_API_KEY` to the key used by the notification service. Set `PAYMENT_INTERNAL_API_KEY` (matching `INTERNAL_API_KEY_HASH` in `services/payment`) and `WEBHOOK_HMAC_SECRET` (matching `services/payment`, at least 16 characters) for booking checkout and webhook verification. `PORT` defaults to `3000`; `SEED_USER_PASSWORD` optionally replaces the demo account password. Optional runtime controls:

- `DB_STATEMENT_TIMEOUT_MS` (default `5000`): PostgreSQL `statement_timeout` applied to every pooled connection in `knexfile.js`.
- `LOG_LEVEL` (default `info`, `silent` under `NODE_ENV=test`): `pino-http` structured log verbosity. Requests include `x-request-id` and redact `Authorization` and `X-Hold-Token` headers.
- `TRUST_PROXY`: set to `1` behind a single reverse proxy (Render/Nginx) so rate limiting uses the real client IP.
- `RATE_LIMIT_DISABLED=true` or per-bucket overrides `RATE_LIMIT_GLOBAL_MAX` (`300`/min), `RATE_LIMIT_AUTH_MAX` (`40`/15 min), `RATE_LIMIT_HOLDS_MAX` (`30`/min), `RATE_LIMIT_CHECK_IN_MAX` (`120`/min). Rate limiting is automatically disabled under `NODE_ENV=test`.

Never commit either `.env` file.

`npm run dev -w @cinema/api` watches source files. For a non-watching process, use `npm start -w @cinema/api`. Database creation is handled by the Compose PostgreSQL initialization script on a new volume; the migration command creates tables in an existing database, not the database itself.

## Check the API

```bash
curl http://localhost:3000/api/health
curl 'http://localhost:3000/api/movies?limit=5'
curl 'http://localhost:3000/api/movies/autocomplete?q=phim'
curl 'http://localhost:3000/api/movies/hanh-trinh-bat-hao/share'
curl 'http://localhost:3000/api/showtimes?status=on_sale&format=2D&limit=10'
```

`GET /api/health` returns `{"status":"ok"}` to confirm the server responds; it does not query PostgreSQL. The movie list responds with `data` and `pagination`. Movie and genre reads are public; POST/PATCH/DELETE require an admin access token. See [movie catalog API](docs/movie-catalog-api.md) for query parameters, payloads and error codes.

The movie share endpoint returns HTML with Open Graph metadata. Set `CLIENT_ORIGIN` in `services/api/.env` to the public client URL so links from that page open the correct site.

| Main API | Purpose and access |
| --- | --- |
| `/api/auth/*` | Register, verify, sign in and read the current profile. See [Auth API](../../docs/auth-api.md). |
| `/api/cinemas` and nested room/seat routes | Public reads and admin writes. See [Cinema setup API](../../docs/cinema-room-seat-api.md). |
| `/api/ticket-prices`, `/api/combos` | Read price rules and combos. Admin writes require a bearer token. See [Catalog API](../../docs/ticket-price-combo-api.md). |
| `GET /api/showtimes`, `GET /api/showtimes/:id` | Public screening reads with `movie_id`, `cinema_id`, `format` (`2D`/`3D`/`IMAX`), `status`, `from` and `to` filters. Automatically advances overdue `on_sale`/`started` screenings to `started`/`completed`. Admin and cinema-scoped Manager can `POST` or `PATCH` (15-minute turnaround overlap check, past-start rejection). |
| `GET /api/showtimes/:id/attendees` | Lists confirmed, active tickets and check-in summary (`total`, `checked_in`, `not_checked_in`). Requires `admin`, `manager`, or `staff` (cinema-scoped via `scopeToCinema`). |
| `GET /api/showtimes/:id/seats`, `POST /api/showtimes/:id/holds`, `DELETE /api/holds/:id` | Read live seat inventory, create a 10-minute hold (max 8 seats per request) and release it using `X-Hold-Token`. |
| `POST /api/check-in/lookup`, `POST /api/check-in` | Preview and confirm single-use QR ticket check-in (`tickets.checked_in_at` / `checked_in_by`). Uses `POST` to keep QR tokens out of URLs/logs, row locking (`forUpdate`) to block double-entry races, and `scopeToCinema` for `staff`/`manager`. |
| `POST /api/bookings` | Create a pending booking from held seats (authenticated customer or guest) and initiate payment checkout. |
| `POST /api/webhooks/payment` | Receive HMAC-SHA256 signed payment outcomes (`payment.succeeded` / `payment.failed`) from `services/payment`. |
| `GET /api/bookings/mine`, `POST /api/bookings/mine/:code/cancel` | Authenticated customer booking history and cancellation of an owned booking. A different customer's code returns `404`. |
| `GET /api/admin/bookings`, `GET /api/admin/bookings/:id` | Admin and cinema-scoped Manager reads. See [Admin Booking API](../../docs/admin-booking-api.md). |

Lookup and guest cancellation are available at `GET /api/guest-bookings/:code` and `POST /api/guest-bookings/:code/cancel` with JSON `{ "phone": "0900000001" }`. Public lookup returns guest bookings only; a customer bearer token also permits lookup of that customer's own bookings. Other customers' codes still return `404`. Guest cancellation requires the booking phone; customer cancellation requires an authenticated owner. Both cancel the whole order only. At least 24 hours before the showtime, a confirmed booking receives a simulated 100% refund; from 3 hours to under 24 hours, 70% of the total ticket and combo amount, rounded down to whole VND; under 3 hours, cancellation is unavailable. Pending bookings can be cancelled at least 3 hours ahead without refund. Checked-in tickets cannot be cancelled. The server evaluates deadlines in Asia/Ho_Chi_Minh, voids tickets, releases seats, and records `refund_amount`, `refund_percent` and `refunded_at`. For paid bookings it first records the idempotent simulated refund through Payment using `x-api-key`; a failed Payment call leaves the booking unchanged. Lookup returns the refund quote and exact cutoff instants without contact details or QR tokens. A new database seeds `DEMOBK02` as pending; reseeding does not reset it after it is cancelled. Guest endpoints allow five requests per minute per IP and booking code, returning `429` with `Retry-After` when exceeded. The limiter is per API process; a shared rate-limit store is needed for multiple replicas.

`GET /api/reports/sales?from=2026-12-01&to=2026-12-31` requires an admin or manager bearer token. Optional `movie_id` and `cinema_id` filter the results; managers are restricted to their assigned cinema. Revenue follows the showtime's date in Asia/Ho_Chi_Minh and includes only applied `payment.succeeded` events. The response contains `summary`, `byDay`, `byMovie`, and `byCinema`. Each group includes `soldTickets` (tickets belonging to successfully paid bookings, including later cancellations), `tickets` (currently active tickets), `capacity`, and `occupancyPercent` (`tickets / capacity * 100`).

The generated OpenAPI document is at `/openapi.json`, with Swagger UI at `/docs/`. It covers the registered auth, cinema setup, price/combo, showtimes (including attendees), seat holds, check-in, bookings and Admin Booking operations.

`POST /api/webhooks/payment` verifies `x-webhook-signature`, `x-webhook-timestamp` (5-minute replay tolerance via `WEBHOOK_TOLERANCE_SECONDS`), and `x-webhook-id` against the raw request body using `WEBHOOK_HMAC_SECRET`, returning `401` on invalid or expired signatures. Processed events are deduplicated atomically in `payment_events`: `payment.succeeded` transitions the pending booking to `confirmed`, marks `showtime_seats` as `sold`, issues active `tickets` with URL-safe `qr_token` values, and triggers `e_ticket` email delivery via `services/notification` (keeping the booking confirmed even if email delivery fails); `payment.failed` cancels the booking (`payment_failed`) and releases held seats back to `available`.

## Tests & Benchmark

```bash
npm test -w @cinema/api
npm run test:integration -w @cinema/api
npm run test:security -w @cinema/api
node services/api/scripts/benchmark-api.mjs --base http://localhost:3000 --showtime 1 --concurrency 20 --requests 200
```

The first command runs the API's Node test suite. `test:integration` runs only Movie Catalog. `test:security` runs the JWT, refresh token, CSRF and CORS tests described in [Security testing](../../docs/auth-security-testing.md). Movie Catalog, booking/cancellation and reports accept `MOVIE_CATALOG_TEST_DATABASE_URL`, `BOOKINGS_TEST_DATABASE_URL` and `REPORTS_TEST_DATABASE_URL` respectively, with `DATABASE_URL` as fallback. Login, registration and user schema tests use `AUTH_TEST_DATABASE_URL`. Check-in and showtimes/seat-holds integration tests use `CHECK_IN_TEST_DATABASE_URL` and `SHOWTIMES_TEST_DATABASE_URL`. The [integration guide](../../docs/api-integration-testing.md) lists the dedicated cinema, authorization and Admin Booking variables. Database-dependent suites can skip when the corresponding URL is absent. Use separate local test databases and check the skip count.
