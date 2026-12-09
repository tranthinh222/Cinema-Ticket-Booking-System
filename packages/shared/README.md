# Shared Package (`@cinema/shared`)

Shared schemas, constants, and server-to-server security helpers used across backend services.

## Security Utilities (`@cinema/shared/security`)

- **API Key (`verifyApiKey`, `hashApiKey`):** Constant-time SHA-256 digest comparison (`crypto.timingSafeEqual`) supporting key rotation via arrays.
- **Webhook HMAC (`signWebhook`, `verifyWebhookSignature`):** HMAC-SHA256 signature binding `timestamp` and `eventId` with a 5-minute replay tolerance window.
- **Service Token (`generateServiceKeyPair`, `signServiceToken`, `verifyServiceToken`):** Short-lived (60s) Ed25519 (`EdDSA`) JWTs via `jose` with `iss`, `aud`, `scope`, and `exp` verification.

## Scripts

```bash
npm test -w @cinema/shared
```
