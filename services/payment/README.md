# Payment Service (`@cinema/payment`)

Mock payment gateway and HMAC-SHA256 webhook delivery service for the Cinema Ticket Booking System. Express 5 and Zod handle HTTP validation and OpenAPI generation, while Knex manages the dedicated `cinema_payment` PostgreSQL database (`payment_transactions` and `webhook_deliveries`). See the [database design](../../docs/database-design.md#payment) for table ownership and constraints.

SePay VietQR, webhook configuration, and manual-refund operations are documented in [SePay Test mode setup](../../docs/sepay-sandbox-setup.md). The default `mock` provider uses a simulated checkout and refund; `sepay` uses bank-transfer confirmation and does not simulate refunds.

## Place in the architecture

Payment is called only by Core (`X-API-Key`) and by the customer's browser on the checkout page. It reports results back to Core with signed, retried webhooks and never reads Core's database. It owns the `cinema_payment` database. See the [architecture overview](../../docs/architecture.md).

## Architecture & Key Modules

- [`src/app.js`](src/app.js) — Express app factory with Helmet CSP (`formAction` restricted to `'self'` + `ALLOWED_RETURN_ORIGINS`), `pino-http` request correlation (`x-request-id`), and JSON size limits (`100kb`).
- [`src/openapi/document.js`](src/openapi/document.js) & [`src/openapi/router.js`](src/openapi/router.js) — OpenAPI 3.1.0 schema generator (`@asteasolutions/zod-to-openapi`) and Swagger UI routes (`/openapi.json`, `/docs/`).
- [`src/routes/payments.js`](src/routes/payments.js) — Transaction initiation, content-negotiated mock checkout HTML/JSON, outcome completion, and manual webhook retry endpoints.
- [`src/repositories/paymentStore.js`](src/repositories/paymentStore.js) — Transactional PostgreSQL repository (`FOR UPDATE` row locking, idempotent replay/conflict detection, outbox persistence, `FOR UPDATE SKIP LOCKED` retry leasing, and overdue expiration).
- [`src/services/webhookService.js`](src/services/webhookService.js) — HMAC-SHA256 webhook signing (`@cinema/shared/security`), immediate in-request retries, and exponential backoff scheduling.
- [`src/services/webhookRetryWorker.js`](src/services/webhookRetryWorker.js) & [`src/services/paymentExpirationWorker.js`](src/services/paymentExpirationWorker.js) — Background polling workers with overlap guards and graceful `SIGTERM`/`SIGINT` shutdown.

---

## OpenAPI 3.1 & Swagger UI

Interactive API documentation and the machine-readable specification are served directly by the service:

- **Swagger UI:** [`http://localhost:3001/docs/`](http://localhost:3001/docs/) (`GET /docs` redirects `302` to `/docs/`)
- **OpenAPI 3.1 JSON:** [`http://localhost:3001/openapi.json`](http://localhost:3001/openapi.json)

The specification documents all HTTP endpoints, security schemes (`InternalApiKey` via `x-api-key` and `CheckoutTokenQuery` via `?token=`), response error codes (`VALIDATION_ERROR`, `IDEMPOTENCY_KEY_CONFLICT`, `INVALID_CHECKOUT_TOKEN`, `TRANSACTION_EXPIRED`, `TRANSACTION_ALREADY_FINALIZED`), and the outgoing `paymentOutcome` webhook contract.

---

## End-to-End Payment → Webhook → Retry Flow

```mermaid
sequenceDiagram
    autonumber
    participant Client as Browser / Client
    participant Core as Core API (:3000)
    participant Pay as Payment Service (:3001)
    participant DB as cinema_payment DB

    Client->>Core: POST /api/bookings (hold_id, combos, customer, return_url)
    Core->>Pay: POST /payments (x-api-key, bookingId, amount, idempotencyKey, expiresAt)
    Pay->>DB: INSERT payment_transactions (status='pending', expires_at)
    Pay-->>Core: 201 { transaction, checkoutUrl (with HMAC token) }
    Core-->>Client: 201 { booking, payment: { checkout_url } }

    Client->>Pay: GET /payments/:id?token=... (Accept: text/html)
    Pay->>DB: expireTransactionIfDue() if overdue
    Pay-->>Client: 200 Mock Checkout HTML (or expired notice)

    Client->>Pay: POST /payments/:id/complete (outcome='succeeded' | 'failed', token)
    Pay->>DB: SELECT ... FOR UPDATE + UPDATE status + INSERT webhook_deliveries (outbox)

    alt Immediate Webhook Delivery (up to WEBHOOK_MAX_ATTEMPTS = 3)
        Pay->>Core: POST /api/webhooks/payment (HMAC headers + raw JSON)
        Core-->>Pay: 200 OK (applied / ignored)
        Pay->>DB: UPDATE webhook_deliveries SET delivered_at = now()
    else Core API unreachable or returns 5xx/429
        Pay->>DB: Increment attempts, schedule next_retry_at (exponential backoff)
        Note over Pay,DB: Background webhookRetryWorker polls every WEBHOOK_RETRY_INTERVAL_MS<br/>claims due rows via FOR UPDATE SKIP LOCKED up to WEBHOOK_MAX_TOTAL_ATTEMPTS = 8
        Pay->>Core: Retry POST /api/webhooks/payment (fresh timestamp + HMAC signature)
        Core-->>Pay: 200 OK
        Pay->>DB: Mark webhook_deliveries.delivered_at
    end

    Pay-->>Client: 303 See Other -> return_url?transactionId=...&status=...
```

---

## Transaction Lifecycle (`payment_transactions`)

Transactions follow four states: `pending`, `succeeded`, `failed`, and `expired`.

An internal `POST /payments/refunds` endpoint records a **simulated refund** for an existing successful transaction. It requires `x-api-key` and JSON `{ "transactionId": 1, "bookingId": 1, "refundAmount": 129500 }`. The booking ID must match the transaction and the refund must be positive and no greater than the original amount. The first request returns `201` with the transaction and `alreadyRefunded: false`; an identical replay returns `200` with `alreadyRefunded: true`. Conflicting amounts or an unfinished payment return `409`. The successful payment status stays `succeeded`; `refund_amount` and `refunded_at` record the reversal without another outcome webhook. The Core API chooses 100% or 70% from the showtime cutoff and calls this endpoint before finalizing a cancellation.

1. **Initiation (`POST /payments`)**
   - Requires `x-api-key` matching `INTERNAL_API_KEY_HASH` (SHA-256 hex compared in constant time).
   - Validates `{ bookingId, amount, idempotencyKey, returnUrl, expiresAt? }`. `returnUrl` must use `http`/`https` and match `ALLOWED_RETURN_ORIGINS`. `idempotencyKey` may also be passed via the `Idempotency-Key` header (if both are supplied, they must match).
   - Inserts a `pending` row inside a transaction:
     - **New key:** returns `201 Created` with `{ transaction, checkoutUrl }`.
     - **Identical replay:** returns `200 OK` with the existing transaction and `checkoutUrl`.
     - **Same key, different `bookingId` / `amount` / `returnUrl`:** returns `409 Conflict` (`IDEMPOTENCY_KEY_CONFLICT`).
   - Signs `checkoutUrl` query `?token=...` with HMAC-SHA256 over `${transaction.id}:${transaction.idempotency_key}`.

2. **Mock Checkout (`GET /payments/:id` & `POST /payments/:id/complete`)**
   - **Content negotiation on `GET /payments/:id`:**
     - `Accept: application/json` requires `x-api-key` and returns `{ transaction }`.
     - `Accept: text/html` validates `?token=` and renders the mock checkout page. If a `pending` transaction is past `expires_at` (or `created_at + PAYMENT_EXPIRY_MINUTES` when `expires_at` is `NULL`), it transitions to `expired` lazily via `expireTransactionIfDue`.
   - **Completion (`POST /payments/:id/complete`):**
     - Validates `?token=` / form `token` and `outcome` (`succeeded` | `failed`).
     - Acquires a row lock (`SELECT ... FOR UPDATE`) and checks deadline & current state:
       - **Already finalized with same `outcome`:** idempotent replay (does not re-insert into `webhook_deliveries`).
       - **Expired (already `expired` or due at completion time):** updates status to `expired` if needed and rejects with `409 TRANSACTION_EXPIRED` for JSON (or redirects `303` with `status=expired` for HTML form submissions).
       - **Already finalized with a different status:** rejects with `409 TRANSACTION_ALREADY_FINALIZED` for JSON (or redirects `303` back to checkout page for HTML forms).
       - **Valid `pending`:** updates `status`, sets `paid_at = now()` on success, and atomically inserts/reads the outbox row in `webhook_deliveries` in the same DB transaction.
     - **Return URL redirect:** For `application/x-www-form-urlencoded` submissions, appends `transactionId` and `status` query parameters to `return_url` and responds with `303 See Other`.

3. **Automatic Expiration (`paymentExpirationWorker.js`)**
   - Runs every `PAYMENT_EXPIRY_INTERVAL_MS` (default `30000` ms; `0` disables), transitioning up to `PAYMENT_EXPIRY_BATCH_SIZE` (`50`) overdue `pending` rows to `expired` in batches (`FOR UPDATE SKIP LOCKED`), independent of browser visits.

---

## Outgoing Webhook & HMAC-SHA256 Signing

Whenever a transaction reaches `succeeded` or `failed`, `paymentStore` records a deterministic outbox row in `webhook_deliveries`:

- **Event ID format:** `evt-txn-${transactionId}-${eventType}` (e.g., `evt-txn-42-payment.succeeded`), enforced `UNIQUE` so an outcome never produces duplicate events.
- **Event types:** `payment.succeeded`, `payment.failed` (with `status` matching `'succeeded'` or `'failed'`).
- **JSON Payload:**

```json
{
  "event_id": "evt-txn-42-payment.succeeded",
  "type": "payment.succeeded",
  "transaction_id": 42,
  "booking_id": 108,
  "amount": 180000,
  "status": "succeeded",
  "paid_at": "2026-12-26T09:15:00.000Z"
}
```

- **Request Headers:**
  - `content-type: application/json`
  - `x-webhook-signature`: `sha256=<64-char hex HMAC-SHA256>`
  - `x-webhook-timestamp`: Unix epoch seconds (e.g. `1766740500`)
  - `x-webhook-id`: Matches `payload.event_id`
  - `x-request-id`: Propagated request ID when available

- **Canonical Signing Formula (`@cinema/shared/security` → `signWebhook`):**
  ```text
  signedPayload = `${timestamp}.${eventId}.${rawJsonBody}`
  signature     = "sha256=" + HMAC_SHA256(WEBHOOK_HMAC_SECRET, signedPayload).hex()
  ```
  Each delivery attempt signs with a fresh `timestamp` so retried deliveries stay inside the Core API's **300-second** replay tolerance window and are verified with `crypto.timingSafeEqual`.

---

## Webhook Retry Strategy & Background Worker (`webhook_deliveries`)

`src/services/webhookService.js` implements a two-tier retry mechanism backed by the `webhook_deliveries` outbox table:

1. **Immediate in-request retries (`deliverWebhookWithRetry`):**
   - Tries up to `WEBHOOK_MAX_ATTEMPTS` (default `3`) times per invocation, capped by remaining lifetime budget (`WEBHOOK_MAX_TOTAL_ATTEMPTS - attempts`).
   - HTTP request timeout per attempt: `5000ms` (`AbortSignal.timeout(5000)`). A `2xx` HTTP response marks `delivered_at = now()` and clears `next_retry_at`.
   - Short delays between immediate attempts: `[250ms, 1000ms, 3000ms]`.
   - On failure (network error, timeout, or non-`2xx` status), increments `attempts`, saves `last_status_code`, and schedules `next_retry_at` using exponential backoff:
     ```text
     delayMs = Math.min(900_000, 15_000 * 2 ** (attemptNumber - 1))
     ```
     (15s → 30s → 60s → 120s → ... capped at 15 minutes).

2. **Background retry worker (`webhookRetryWorker.js`) & manual trigger:**
   - Runs every `WEBHOOK_RETRY_INTERVAL_MS` (default `30000` ms) when `WEBHOOK_HMAC_SECRET` is set and interval `> 0`.
   - Claims due rows (`delivered_at IS NULL AND attempts < WEBHOOK_MAX_TOTAL_ATTEMPTS AND (next_retry_at IS NULL OR next_retry_at <= now())`) with `FOR UPDATE SKIP LOCKED` and stamps a 60-second lease (`next_retry_at = now() + interval '60 seconds'`) so overlapping runs or horizontal instances cannot double-send the same event.
   - Stops retrying permanently once `attempts >= WEBHOOK_MAX_TOTAL_ATTEMPTS` (default `8`).
   - Operators or tests can trigger an immediate retry batch via `POST /payments/webhooks/retry` (`x-api-key` required).
   - Both background workers prevent overlapping ticks and drain active runs gracefully on `SIGTERM`/`SIGINT`.

---

## Endpoints Reference

| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /health` | Public | Health check (`{ status: "ok", service: "payment" }`, `503` if DB unreachable). |
| `GET /openapi.json` | Public | OpenAPI 3.1.0 specification JSON. |
| `GET /docs`, `GET /docs/` | Public | Interactive Swagger UI (`/docs` redirects `302` to `/docs/`). |
| `POST /payments` | `x-api-key` | Create or idempotently replay a pending transaction (`201`/`200`/`409`). |
| `GET /payments/:id` | `x-api-key` (JSON) / `?token=` (HTML) | Inspect transaction JSON or render mock checkout UI. |
| `POST /payments/:id/complete` | `?token=` / form `token` | Record `succeeded`/`failed`, queue & send HMAC webhook, redirect `303` (form) or `200` JSON (`409` if expired/finalized). |
| `POST /payments/webhooks/retry` | `x-api-key` | Retry due undelivered `webhook_deliveries` rows up to `limit` (1–100, default 20). |

---

## Environment Variables

Compose reads the [root environment template](../../.env.example). For a standalone host process, copy [`.env.example`](.env.example) to `.env` in `services/payment` and configure PostgreSQL (`cinema_payment`):

- `NODE_ENV` — `development` | `test` | `production` (default `development`).
- `PORT` — HTTP port (default `3001`).
- `LOG_LEVEL` — Pino log level (default `info`).
- `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` — PostgreSQL connection (default DB `cinema_payment`).
- `API_WEBHOOK_URL` — Core API webhook receiver (default `http://localhost:3000/api/webhooks/payment`).
- `PUBLIC_PAYMENT_URL` — Public base URL used for `checkoutUrl` and OpenAPI server URL (default `http://localhost:3001`).
- `ALLOWED_RETURN_ORIGINS` — Comma-separated allowlist of origins permitted in `returnUrl` and Helmet `formAction` CSP (default `http://localhost:5173`; root [`.env.example`](../../.env.example) also includes `http://127.0.0.1:4174` for Playwright E2E).
- `INTERNAL_API_KEY_HASH` — 64-char SHA-256 hex digest of the internal `x-api-key`.
- `WEBHOOK_HMAC_SECRET` — Shared secret (`>= 16` chars) used to sign outgoing webhooks (`x-webhook-signature`, `x-webhook-timestamp`, `x-webhook-id`).
- `INTERNAL_ED25519_PUBLIC_KEY` — Optional Ed25519 public key config (`>= 16` chars).
- `WEBHOOK_MAX_ATTEMPTS` — Max immediate attempts per run (default `3`, range `1..10`).
- `WEBHOOK_MAX_TOTAL_ATTEMPTS` — Lifetime max attempts per `webhook_deliveries` row (default `8`, must be `>= WEBHOOK_MAX_ATTEMPTS`).
- `WEBHOOK_RETRY_INTERVAL_MS` — Retry worker polling interval in ms; `0` disables (default `30000`).
- `WEBHOOK_RETRY_BATCH_SIZE` — Max `webhook_deliveries` rows claimed per tick (default `20`).
- `PAYMENT_EXPIRY_MINUTES` — Fallback transaction lifetime in minutes when `expiresAt` is omitted (default `10`).
- `PAYMENT_EXPIRY_INTERVAL_MS` — Expiration worker polling interval in ms; `0` disables (default `30000`).
- `PAYMENT_EXPIRY_BATCH_SIZE` — Max expired pending transactions updated per tick (default `50`).
- `PAYMENT_PROVIDER` — `mock` (default) or `sepay`. SePay requires a booking code and disables the mock completion endpoint.
- `SEPAY_ENV` — `sandbox` or `production`; chooses the API v2 host for reconciliation.
- `SEPAY_BANK_ACCOUNT_ID`, `SEPAY_BANK_CODE`, `SEPAY_BANK_ACCOUNT_NUMBER`, `SEPAY_VA_NUMBER` — Linked receiving account, bank, and optional official VA.
- `SEPAY_PAYMENT_CODE_PREFIX` — Payment memo prefix, default `SR`.
- `SEPAY_WEBHOOK_SECRET` — Secret used by SePay to sign the incoming webhook; distinct from `WEBHOOK_HMAC_SECRET`.
- `SEPAY_API_TOKEN`, `SEPAY_RECONCILE_INTERVAL_MS` — API v2 token and reconciliation interval (default 2 minutes; `0` disables polling).

The public SePay receiver is `POST /payments/webhooks/sepay`. It verifies the timestamp and HMAC over the raw JSON body, stores each event idempotently, and confirms a booking only for an exact, on-time transfer to the configured account. A background worker checks API v2 for missed webhooks. See [SePay Test mode setup](../../docs/sepay-sandbox-setup.md) for dashboard settings, simulation, and the deployed URL. Paid SePay bookings cannot use the simulated refund endpoint: it returns `REFUND_UNAVAILABLE`; Core API cancels eligible bookings with a pending manual refund for cinema staff to transfer and record.

---

## Scripts, Docker Compose & Testing

Run from the repository root:

```bash
npm run dev -w @cinema/payment     # Start with --watch
npm start -w @cinema/payment       # Start production server
npm test -w @cinema/payment        # Vitest suite (includes PostgreSQL tests when configured)
```

With Docker Compose (migrations & seeds run automatically before starting on port `3001`):

```bash
docker compose up -d --build payment
docker compose logs -f payment
```

For host execution, configure PostgreSQL, run `npm run migrate:latest -w @cinema/payment` and `npm run seed:run -w @cinema/payment`, then start the service. To include PostgreSQL integration tests (`test/db.integration.test.js`), set `PAYMENT_TEST_DATABASE_URL` to a dedicated local test database.

> **Note:** Payment receives a logical Core `bookingId` and owns `payment_transactions` + `webhook_deliveries`. Core API mounts `POST /api/webhooks/payment` to verify incoming HMAC-SHA256 webhooks, transition bookings (`confirmed` / `cancelled`), issue QR tickets, and trigger e-ticket emails via the Notification Service (while overdue unpaid bookings expire and release seats via background expiration jobs). See the [Security Report](../../docs/security-report.md) for verification details and the server-to-server security comparison.
