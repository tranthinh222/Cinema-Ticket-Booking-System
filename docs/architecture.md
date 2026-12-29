# Service-oriented architecture

StarReel is split into one browser client and three backend services. Each service owns its data, exposes an HTTP API and is deployed as its own container. Services never read another service's database; they cooperate only through authenticated HTTP calls and signed webhooks.

## Components

```mermaid
flowchart LR
    Browser["Browser<br/>React SPA"]
    Caddy["Caddy<br/>HTTPS, static SPA, reverse proxy"]
    API["Core API<br/>services/api :3000"]
    PAY["Payment<br/>services/payment :3001"]
    NOTI["Notification<br/>services/notification :3002"]
    SMTP["Mailpit / SMTP"]
    DBA[("cinema_api")]
    DBP[("cinema_payment")]
    DBN[("cinema_notification")]
    EXT["External: Google Sign-In,<br/>Gemini API, SePay"]

    Browser -- "HTTPS /api, WebSocket" --> Caddy
    Caddy --> API
    Caddy -- "pay domain: checkout page, SePay webhook" --> PAY
    API -- "X-API-Key: create transaction, refund" --> PAY
    PAY -- "HMAC-signed webhook: payment.succeeded" --> API
    API -- "X-API-Key + Ed25519 service token: send email" --> NOTI
    NOTI --> SMTP
    API --- DBA
    PAY --- DBP
    NOTI --- DBN
    API -. "server-side only" .-> EXT
    PAY -. "VietQR, webhook, reconciliation" .-> EXT
```

| Component | Responsibility | Data it owns |
| --- | --- | --- |
| `client` | Customer and admin SPA (React, Vite, TanStack Query). Talks only to the Core API. | None (session state in memory, refresh token in an HttpOnly cookie) |
| `services/api` (Core) | Identity and roles, cinemas/rooms/seats, movies, showtimes, pricing and combos, seat holds (WebSocket updates), bookings, check-in, reports, AI assistant | `cinema_api` |
| `services/payment` | Payment transactions, mock checkout and SePay VietQR checkout, outgoing webhook delivery with retries, SePay reconciliation | `cinema_payment` |
| `services/notification` | Email delivery from templates (verification, password reset, QR e-ticket), idempotent delivery records | `cinema_notification` |
| `packages/shared` | Shared zod schemas, pricing rules and service-token helpers used by the client and services | — |

One PostgreSQL server hosts the three databases. Each service runs its own Knex migrations at startup, so schema changes stay inside the owning service. See [database design](database-design.md) for tables and constraints.

## Service contracts

| Caller → callee | Endpoint | Authentication | Purpose |
| --- | --- | --- | --- |
| Client → Core | `/api/*`, WebSocket for seat holds | JWT access token (15 min) + rotating refresh token cookie | All user actions |
| Core → Payment | `POST /payments`, `POST /payments/refunds` | `X-API-Key` (Payment stores only its SHA-256 hash) | Open a transaction for a booking, request a refund |
| Payment → Core | `POST /api/webhooks/payment` | HMAC-SHA256 over timestamp and body (`X-Webhook-Signature`, `X-Webhook-Timestamp`), 5-minute tolerance, idempotent `event_id` | Confirm a paid booking and issue tickets |
| Core → Notification | `POST /api/notifications/emails` | `X-API-Key` and an Ed25519-signed service token (`aud` = notification) | Send verification, reset-password and e-ticket emails |
| SePay → Payment | `POST /payments/webhooks/sepay` | SePay HMAC-SHA256 signature | Report incoming bank transfers |

Core and Payment publish OpenAPI documents (`/docs`, `/openapi.json`); the Notification contract is described in its [README](../services/notification/README.md). Security tests for these boundaries are in the [security report](security-report.md) and [server-to-server security](notification-s2s-security.md).

## Main flow: booking and payment

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Core API
    participant P as Payment
    participant N as Notification
    C->>A: Hold seats (WebSocket broadcasts the hold)
    C->>A: POST /api/bookings
    A->>P: POST /payments (X-API-Key)
    P-->>A: transaction + checkout URL
    A-->>C: redirect to checkout
    C->>P: Pay (mock button or VietQR transfer)
    P->>A: POST /api/webhooks/payment (HMAC)
    A->>A: Mark booking paid, issue QR tickets
    A->>N: POST /api/notifications/emails (e-ticket)
    N-->>C: Email with QR code
    P-->>C: Redirect back to the booking result page
```

If the webhook fails, Payment retries it with backoff from `webhook_deliveries`; Core treats repeated `event_id`s as no-ops. Unpaid bookings expire through a background job in Core, which releases the seats.

## Why this split

- **Independent failure.** If Notification is down, bookings and payments still complete; only the email is missing. If Payment is down, browsing and seat selection still work.
- **Separate secrets and data.** Only Payment holds payment-provider credentials; only Notification holds SMTP credentials. A compromised Core database does not expose payment provider secrets.
- **Replaceable providers.** The payment provider is switched with `PAYMENT_PROVIDER` (`mock` or `sepay`) without changing Core.
- **Parallel teamwork.** Each member could own a service or module with a stable HTTP contract, which kept merge conflicts small.

The trade-offs are more configuration (service URLs, keys, secrets) and eventual consistency between services, handled with signed, idempotent, retried webhooks.

## Deployment view

All containers run on one VPS with Docker Compose. Caddy is the only public entry point: it terminates HTTPS, serves the built SPA, proxies `/api` to Core and the payment domain to Payment. Internal ports are not published. GitHub Actions runs CI on every pull request and push, and CD deploys `main` after CI passes. Details: [deployment](deployment.md) and [workflow](workflow.md).
