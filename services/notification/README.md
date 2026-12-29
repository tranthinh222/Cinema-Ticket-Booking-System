# Notification service

Sends transactional emails (email verification, password reset, e-tickets, booking cancellation)
for the other services. It has its own database, `cinema_notification`, which stores the history
of every email in the `notifications` table.

## Place in the architecture

Notification is called only by Core, which must send both `X-API-Key` and an Ed25519-signed service token. It renders the email from a template, records it in `cinema_notification` and sends it through SMTP (Mailpit locally). It never calls other services. See the [architecture overview](../../docs/architecture.md).

## Running

With Docker Compose (from the repository root; migrations run automatically):

```bash
docker compose up -d --build notification   # also starts postgres + mailpit
```

On the host, against the compose infrastructure:

```bash
docker compose up -d postgres mailpit
cp services/notification/.env.example services/notification/.env
npm run migrate:latest -w @cinema/notification
npm run dev -w @cinema/notification          # http://localhost:3002
```

Sent emails can be viewed in Mailpit at http://localhost:8025.

```bash
npm test -w @cinema/notification             # unit tests, no database or SMTP needed
# Also run the duplicate protection test on a local PostgreSQL (temporary schema, dropped afterwards):
NOTIFICATION_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/cinema_test npm test -w @cinema/notification
```

## API

### `GET /health`

`200 {"status":"ok"}`, or `503` if the database is unreachable.

### `POST /api/notifications/emails`

Internal endpoint for other services. Requires the shared secret in the `X-API-Key` header
(`NOTIFICATION_API_KEY`; several comma-separated keys are accepted to rotate keys without downtime).
When `SERVICE_TOKEN_PUBLIC_KEYS` is set, the caller must also send a 60-second Ed25519 service
token in `Authorization: Bearer <token>` with `aud` `cinema-notification`, an allowed `iss` and
the `notifications:send` scope. Both checks run before the body is read. See
[server-to-server security](../../docs/notification-s2s-security.md).

```json
{
  "type": "verify_email",
  "to": "customer@example.com",
  "referenceId": 42,
  "idempotencyKey": "verify_email:user:42:1",
  "data": { "fullName": "Nguyễn Văn A", "verifyUrl": "http://localhost:5173/verify-email?token=..." }
}
```

| Status | Meaning |
| ------ | ------- |
| `201` | Email sent |
| `200` | Same `idempotencyKey` was already sent: nothing is resent |
| `202` | Another request is sending the same email right now; ask again later to learn the result |
| `400` | Invalid body or invalid `data` for the template (`error.details` lists the fields) |
| `401` | Missing or invalid API key or service token (`API_KEY_*`, `SERVICE_TOKEN_MISSING`, `SERVICE_TOKEN_INVALID`) |
| `403` | Valid service token without the `notifications:send` scope (`SERVICE_TOKEN_SCOPE`) |
| `409` | `idempotencyKey` was already used for another type or recipient |
| `502` | SMTP failure, recorded as `failed`; retry with the **same** key |

`referenceId` is the user or booking id in the core service (no cross-database foreign key).

### E-tickets

Send one email per confirmed booking, with a key built from the booking id:

```json
{
  "type": "e_ticket",
  "to": "customer@example.com",
  "referenceId": 7,
  "idempotencyKey": "e_ticket:booking:7",
  "data": {
    "customerName": "Nguyễn Văn A",
    "bookingCode": "BK7Q2M8X",
    "movieTitle": "Phim mẫu",
    "cinemaName": "Rạp mẫu Sao Mai",
    "roomName": "Phòng 01",
    "startsAt": "2026-12-20T19:30:00+07:00",
    "totalAmount": 130000,
    "tickets": [
      { "seat": "A1", "qrToken": "<tickets.qr_token>" },
      { "seat": "A2", "qrToken": "<tickets.qr_token>" }
    ]
  }
}
```

Each ticket gets its own QR code, an inline PNG that contains exactly `qrToken` and nothing else, so
check-in can look it up in `tickets.qr_token`. Tokens are 16 to 128 characters from `A-Z a-z 0-9 . _ -`
and must be random, for example `randomBytes(32).toString('base64url')`.

### Duplicate protection

- `idempotency_key` is unique, so each key has one row and is sent once.
- A failed email is sent again when the same key is posted again. Of several parallel requests only
  one claims the row (`claimed_at`) and sends; the others get `202`.
- If the service stops in the middle of a send, the row stays `queued`. After 5 minutes the next request
  with that key takes over. If the first copy had in fact left, the customer can get a second one: a
  duplicate is better than a missing ticket. Both have the same `Message-ID`, so some mailboxes show only one.
- Nothing is retried on its own: the caller must post again after a `502`, a `202` or a timeout.

Verification links, reset links, booking links and QR tokens are stored as `[redacted]` in `payload`.

### Templates and their `data`

| `type` | Required `data` fields |
| ------ | ---------------------- |
| `verify_email` | `fullName`, `verifyUrl`, optional `expiresInHours` (default 24) |
| `reset_password` | `fullName`, `resetUrl`, optional `expiresInMinutes` (default 30) |
| `e_ticket` | `customerName`, `bookingCode`, `movieTitle`, `cinemaName`, `roomName`, `startsAt` (ISO 8601 with offset), `tickets[]` (`seat`, `qrToken`), `totalAmount` (VND), optional `manageUrl` |
| `booking_cancelled` | `customerName`, `bookingCode`, `movieTitle`, `startsAt` |

Templates live in `src/templates/`. All values are HTML-escaped and links must be `http(s)`.
