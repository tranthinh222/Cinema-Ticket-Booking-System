# Payment Service (`@cinema/payment`)

Mock payment service for the Cinema Ticket Booking System (`cinema_payment` database: `payment_transactions` and `webhook_deliveries`).

## Scripts

Run from the repository root:

```bash
npm run dev -w @cinema/payment     # Start with --watch
npm start -w @cinema/payment       # Start production server
npm test -w @cinema/payment        # Run unit tests (Vitest)
```

## Environment Variables

- `API_WEBHOOK_URL` — Core API webhook receiver (default `http://localhost:3000/api/webhooks/payment`).
- `PUBLIC_PAYMENT_URL` — Public base URL used to build `checkoutUrl` (default `http://localhost:3001`).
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
- `POST /payments/:id/complete` — Records `succeeded` or `failed`, logs to `webhook_deliveries`, delivers an HMAC-signed webhook with retries, and redirects `303` to `return_url` for form submissions.
- `POST /payments/:id/refund` *(internal `x-api-key`)* — Marks a `succeeded` transaction as `refunded` and delivers a signed `payment.refunded` webhook.
- `POST /payments/webhooks/retry` *(internal `x-api-key`)* — Retries due undelivered `webhook_deliveries` rows below `WEBHOOK_MAX_TOTAL_ATTEMPTS`.

## Background Retry Worker

When `WEBHOOK_HMAC_SECRET` is configured and `WEBHOOK_RETRY_INTERVAL_MS > 0`, `server.js` runs a polling worker that retries due rows in `webhook_deliveries` with exponential backoff (`next_retry_at`) up to `WEBHOOK_MAX_TOTAL_ATTEMPTS`, and drains any active run gracefully on `SIGTERM`/`SIGINT`.

## Docker

Build from the repository root:

```bash
docker build -f services/payment/Dockerfile -t cinema-payment .
docker run --rm -p 3001:3001 cinema-payment
```
