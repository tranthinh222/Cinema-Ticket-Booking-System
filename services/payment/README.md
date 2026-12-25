# Payment Service (`@cinema/payment`)

Mock payment service for the Cinema Ticket Booking System. Express and Zod handle requests, and Knex manages PostgreSQL tables `payment_transactions` and `webhook_deliveries`. See the [database design](../../docs/database-design.md#payment) for their ownership and constraints.

- `src/routes/payments.js` handles initiation, checkout, completion and retry requests.
- `src/repositories/paymentStore.js` persists transactions and delivery state.
- `src/services/` handles webhook delivery and background retries, and `src/db/` contains migrations and demo seed data.

## Scripts

Run from the repository root:

```bash
npm run dev -w @cinema/payment     # Start with --watch
npm start -w @cinema/payment       # Start production server
npm test -w @cinema/payment        # Vitest, including PostgreSQL tests when configured
```

## Environment Variables

Compose reads the [root environment template](../../.env.example). For a host process, copy [the service template](.env.example) to `.env` in this service directory and configure the dedicated `cinema_payment` database using `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`, or use `DATABASE_URL`. Keep keys and credentials in the local environment.

- `API_WEBHOOK_URL` — Core API webhook receiver (default `http://localhost:3000/api/webhooks/payment`).
- `PUBLIC_PAYMENT_URL` — Public base URL used to build `checkoutUrl` (default `http://localhost:3001`).
- `ALLOWED_RETURN_ORIGINS` — Comma-separated allowed origins for `returnUrl` redirects and Helmet `form-action` CSP (default `http://localhost:5173`; `.env.example` also includes `http://127.0.0.1:4174` for Playwright E2E).
- `WEBHOOK_MAX_ATTEMPTS` — Max immediate delivery attempts per webhook run (default `3`).
- `WEBHOOK_MAX_TOTAL_ATTEMPTS` — Lifetime max delivery attempts per `webhook_deliveries` row (default `8`).
- `WEBHOOK_RETRY_INTERVAL_MS` — Background retry polling interval in ms; `0` disables polling (default `30000`).
- `WEBHOOK_RETRY_BATCH_SIZE` — Max due `webhook_deliveries` rows retried per worker tick (default `20`).
- `INTERNAL_API_KEY_HASH` — SHA-256 hex digest of the internal `x-api-key` required for server-to-server routes.
- `WEBHOOK_HMAC_SECRET` — Secret used to sign outgoing webhooks (`x-webhook-signature`, `x-webhook-timestamp`, `x-webhook-id`).

## Endpoints

- `GET /health` — Returns `{ "status": "ok", "service": "payment" }` (or `503` if a database handle is provided and unreachable).
- `POST /payments` *(internal `x-api-key`)* — Creates (or idempotently replays) a pending `payment_transactions` row for `{ bookingId, amount, idempotencyKey, returnUrl }` and returns `{ transaction, checkoutUrl }`.
- `GET /payments/:id` — Returns transaction JSON, or an HTML mock checkout page when `Accept: text/html`.
- `POST /payments/:id/complete` — Records `succeeded` or `failed`, logs to `webhook_deliveries`, delivers an HMAC-signed webhook with retries, and redirects `303` to `return_url` for form submissions. Use the checkout URL/token returned by initiation when checkout token protection is configured.
- `POST /payments/webhooks/retry` *(internal `x-api-key`)* — Retries due undelivered `webhook_deliveries` rows below `WEBHOOK_MAX_TOTAL_ATTEMPTS`.

## Background Retry Worker

When `WEBHOOK_HMAC_SECRET` is configured and `WEBHOOK_RETRY_INTERVAL_MS > 0`, `server.js` runs a polling worker that retries due rows in `webhook_deliveries` with exponential backoff (`next_retry_at`) up to `WEBHOOK_MAX_TOTAL_ATTEMPTS`, and drains any active run gracefully on `SIGTERM`/`SIGINT`.

## Docker Compose and database setup

From the repository root, after following the [Compose setup](../../README.md#running-with-docker-compose):

```bash
docker compose up -d --build payment
docker compose logs -f payment
```

Compose applies migrations and loads demo data before starting Payment on port 3001 by default. For host execution, configure a pre-created database, run `npm run migrate:latest -w @cinema/payment` and `npm run seed:run -w @cinema/payment`, then start the service. Run PostgreSQL tests with `PAYMENT_TEST_DATABASE_URL` pointing to a separate local test database.

Payment receives a logical Core booking ID and owns the payment state. Core mounts `POST /api/webhooks/payment` to verify incoming HMAC-SHA256 webhooks, transition bookings (`confirmed` / `cancelled`), issue QR tickets, and trigger e-ticket emails via the Notification Service. See the [Security Report](../../docs/security-report.md) for verification details and the server-to-server security comparison.
