# Shared Package (`@cinema/shared`)

Shared schemas, constants, and server-to-server security helpers used across backend services.

## Security Utilities (`@cinema/shared/security`)

- **API Key (`verifyApiKey`, `hashApiKey`):** Constant-time SHA-256 digest comparison (`crypto.timingSafeEqual`) supporting key rotation via arrays.
- **Webhook HMAC (`signWebhook`, `verifyWebhookSignature`):** HMAC-SHA256 signature binding `timestamp` and `eventId` with a 5-minute replay tolerance window.
- **Service Token (`generateServiceKeyPair`, `signServiceToken`, `verifyServiceToken`):** Short-lived (60s) Ed25519 (`EdDSA`) JWTs via `jose` with `iss`, `aud`, `scope`, and `exp` verification.

## Pricing Utilities (`@cinema/shared/pricing`)

- Pure ticket and combo pricing module (`resolveDayType`, `resolveTicketUnitPrice`, `calculateSeatsPricing`, `calculateCombosPricing`, `calculateBookingPricing`) evaluated in `Asia/Ho_Chi_Minh`.
- **Browser / Client usage:** Always import from `@cinema/shared/pricing` rather than the root `@cinema/shared` entrypoint (which re-exports `@cinema/shared/security` and relies on `node:crypto`).
- **PostgreSQL `DATE` columns (`holidays.holiday_date`):** Select `holiday_date::text` or configure `pg.types.setTypeParser(1082, (v) => v)` so dates are not shifted by the Node process timezone before `normalizeHolidayDates`.

## Scripts

```bash
npm test -w @cinema/shared
```
