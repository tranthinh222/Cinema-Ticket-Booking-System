# Payment Service (`@cinema/payment`)

Mock payment service for the Cinema Ticket Booking System (`cinema_payment` database).

## Scripts

Run from the repository root:

```bash
npm run dev -w @cinema/payment     # Start with --watch
npm start -w @cinema/payment       # Start production server
npm test -w @cinema/payment        # Run unit tests (Vitest)
```

## Environment Variables

- `PUBLIC_PAYMENT_URL` — Public base URL used to build `checkoutUrl` (default `http://localhost:3001`).
- `INTERNAL_API_KEY_HASH` — SHA-256 hex digest of the internal `x-api-key` required for server-to-server routes.

## Endpoints

- `GET /health` — Returns `{ "status": "ok", "service": "payment" }` (or `503` if a database handle is provided and unreachable).
- `POST /payments` *(internal `x-api-key`)* — Creates (or idempotently replays) a pending `payment_transactions` row for `{ bookingId, amount, idempotencyKey, returnUrl }` and returns `{ transaction, checkoutUrl }`.
- `GET /payments/:id` — Returns transaction JSON, or an HTML mock checkout page when `Accept: text/html`.
- `POST /payments/:id/complete` — Records `succeeded` or `failed` and redirects `303` to `return_url` for form submissions (or returns JSON).
- `POST /payments/:id/refund` *(internal `x-api-key`)* — Marks a `succeeded` transaction as `refunded`.

## Docker

Build from the repository root:

```bash
docker build -f services/payment/Dockerfile -t cinema-payment .
docker run --rm -p 3001:3001 cinema-payment
```
