# Notification service

Sends transactional emails (email verification, password reset, e-tickets, booking cancellation)
for the other services. It has its own database, `cinema_notification`, which stores the history
of every email in the `notifications` table.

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
```

## API

### `GET /health`

`200 {"status":"ok"}`, or `503` if the database is unreachable.

### `POST /api/notifications/emails`

Internal endpoint for other services. Requires the shared secret in the `X-API-Key` header
(`NOTIFICATION_API_KEY`; several comma-separated keys are accepted to rotate keys without downtime).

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
| `200` | Same `idempotencyKey` was already sent (or is in progress): nothing is resent |
| `400` | Invalid body or invalid `data` for the template (`error.details` lists the fields) |
| `401` | Missing or invalid API key |
| `409` | `idempotencyKey` was already used for another type or recipient |
| `502` | SMTP failure, recorded as `failed`; retry with the **same** key |

`referenceId` is the user or booking id in the core service (no cross-database foreign key).

### Templates and their `data`

| `type` | Required `data` fields |
| ------ | ---------------------- |
| `verify_email` | `fullName`, `verifyUrl`, optional `expiresInHours` (default 24) |
| `reset_password` | `fullName`, `resetUrl`, optional `expiresInMinutes` (default 30) |
| `e_ticket` | `customerName`, `bookingCode`, `movieTitle`, `cinemaName`, `roomName`, `startsAt` (ISO 8601 with offset), `seats[]`, `totalAmount` (VND), optional `manageUrl` |
| `booking_cancelled` | `customerName`, `bookingCode`, `movieTitle`, `startsAt`, `refundAmount` |

Templates live in `src/templates/`. All values are HTML-escaped and links must be `http(s)`.
