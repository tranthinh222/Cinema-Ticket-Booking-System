# Security Verification & Server-to-Server Comparison Report

- **System:** Cinema Ticket Booking System (CTBS)
- **Task:** CTBS-137 — Module Documentation & Security Report (Section 3.1 + Server-to-Server Security)
- **Assessment Date:** 2026-12-25 (evaluated against `dev` @ `c73cb26`, with live Docker/PostgreSQL verification on `4ee1696`)
- **Related Documents:**
  - [Authorization & IDOR Testing Specification](authorization-idor-testing.md)
  - [Database Design](database-design.md)
  - [Shared Package `@cinema/shared`](../packages/shared/README.md)
  - [Core API `@cinema/api`](../services/api/README.md)
  - [Payment Service `@cinema/payment`](../services/payment/README.md)
  - [Notification Service `@cinema/notification`](../services/notification/README.md)

---

## 1. Security Architecture Overview & Trust Boundaries

The platform is separated into **1 React SPA (`client`)** and **3 independent Express services** (`api`, `payment`, `notification`). Each backend service owns its dedicated PostgreSQL database (`cinema_api`, `cinema_payment`, `cinema_notification`) with no shared database connections. Shared server-to-server security primitives live in `@cinema/shared/security`.

### 1.1 Trust Boundaries & Cross-Service Authentication Flow

```mermaid
sequenceDiagram
  autonumber
  actor User as "Customer (Browser SPA)"
  participant API as "Core API (@cinema/api)"
  participant Pay as "Payment Service (@cinema/payment)"
  participant Notif as "Notification Service (@cinema/notification)"

  User->>API: "POST /api/bookings (15m JWT Bearer or Guest Hold Token)"
  API->>Pay: "POST /payments (x-api-key + x-request-id)"
  Note over Pay: "SHA-256 + timingSafeEqual against INTERNAL_API_KEY_HASH"
  Pay-->>API: "201 { transaction, checkoutUrl } (HMAC checkout token)"
  API-->>User: "201 { booking, payment.checkout_url }"

  User->>Pay: "Complete payment (validates checkout token & ALLOWED_RETURN_ORIGINS)"
  Pay->>API: "POST /api/webhooks/payment (x-webhook-signature, x-webhook-timestamp, x-webhook-id)"
  Note over API: "Verify HMAC-SHA256 over req.rawBody (+-300s window) + payment_events replay guard"
  API->>Notif: "POST /api/notifications/emails (X-API-Key, type=e_ticket, idempotencyKey)"
  Note over Notif: "SHA-256 + timingSafeEqual against API keys + idempotency"
  Notif-->>API: "202 / 200 E-ticket QR email queued"
  Pay-->>User: "303 Redirect -> returnUrl (within ALLOWED_RETURN_ORIGINS)"
```

### 1.2 Assessment Status Definitions

- **Passed:** Fully implemented on `dev` and verified by automated tests.
- **Partial:** Core controls are implemented, with specific hardening items remaining at the application/route or deployment level.
- **Pending:** Database schema/libraries exist or implementation is on a feature branch not yet merged into `dev`.

---

## 2. Section 3.1 Security Verification Results

| # | Requirement (Spec Section 3.1) | Status | Implemented Controls in Codebase | Verification Evidence |
| --- | --- | --- | --- | --- |
| 1 | JWT Authentication | **Passed** | `signAccessToken` / `verifyAccessToken` (`services/api/src/auth/tokens.js`) enforce `HS256` explicitly, `15-minute` TTL (`ACCESS_TOKEN_TTL_SECONDS = 900`), mandatory `JWT_ACCESS_SECRET >= 32 bytes` (`services/api/src/config/env.js`), and strict checks on signature, `iss`, `aud`, `exp`, and `requiredClaims: ['sub', 'iat', 'exp']`. The SPA keeps access tokens in memory only. | `auth-tokens.test.js`, `auth-token-verify.test.js`, `authenticate.test.js`, `auth-login.test.js` |
| 2 | Refresh Token Rotation | **Pending** | The `refresh_tokens` schema (`token_hash` SHA-256, `family_id`, `previous_token_id` `UNIQUE`, `revoked_at`) is in place via migration `20261204000100_create_refresh_tokens_and_user_tokens.js`. `POST /api/auth/refresh` and `POST /api/auth/logout` with `HttpOnly` cookie rotation and reuse revocation are implemented on `origin/feature/auth-refresh-token` (`049f48e`), pending merge into `dev`. | Schema & DB constraints verified; HTTP/PostgreSQL rotation tests exist on `feature/auth-refresh-token`, pending on `dev` |
| 3 | Authorization & IDOR Prevention | **Passed** | Server-side enforcement via `authenticate`, `authorize(roles)`, and `scopeToCinema` (`services/api/src/middlewares/`); `holdAdapter.js` enforces hold ownership (`403 HOLD_FORBIDDEN`); `guest-bookings/store.js` permits public reads of guest bookings and authenticated reads of only the requesting customer's bookings, while guest cancellation compares phone numbers via `timingSafeEqual`. | `authorization-idor.integration.test.js`, `customer-bookings.integration.test.js`, `scope-to-cinema.test.js`, `admin-writes.test.js`, `hold-adapter.test.js` ([details](authorization-idor-testing.md)) |
| 4 | Injection & XSS Protection | **Passed** | Knex uses parameterized queries; movie catalog filters/sorts use strict whitelists; all inputs validate with Zod `.strict()`. React escapes rendered output by default; SSR share page (`services/api/src/movie-catalog/share-page.js`) escapes HTML (`escapeHtml`), allows only `https:` poster URLs, and sets CSP `default-src 'none'`; email templates (`services/notification/src/templates/index.js`) escape HTML and omit raw `qr_token` text. | `movie-catalog.unit.test.js`, `admin-writes.test.js`, `services/notification/test/templates.test.js` |
| 5 | CSRF & CORS | **Partial** | Core API uses `Authorization: Bearer` headers (not auto-sent cookies), mitigating classic CSRF on bearer endpoints. `services/payment` validates `returnUrl` against `ALLOWED_RETURN_ORIGINS` (anti-open-redirect) and sets Helmet CSP `form-action`. **Gap:** `services/api/src/app.js` uses default `cors()` instead of restricting to `CLIENT_ORIGIN`; `Origin` validation for cookie-based refresh/logout is on the pending refresh-token branch. | `services/payment/test/payments.test.js`, `services/payment/test/app.test.js` |
| 6 | Denial of Service (DoS) | **Partial** | Account lockout for `15 minutes` after `5` failed logins (`423 ACCOUNT_LOCKED`, `Retry-After` in `auth/service.js`); guest lookup/cancel rate limit `5 req / 60s` per IP and booking code (`429 GUEST_BOOKING_RATE_LIMIT` in `guest-bookings/rate-limit.js`); `100kb` JSON body limit on `payment` & `notification`; pagination capped at `limit <= 100` (`paginate.js`); `5000ms` outbound timeout (`AbortSignal.timeout`) from Core to `payment` and `notification`; `10-minute` `seat_holds` expiry and per-session seat cap. **Gap:** Dedicated router-level rate limiters for `/api/auth/login`, seat holds, and check-in, plus PostgreSQL `statement_timeout` in `services/api/src/db/knex.js`, are not yet configured. | `auth-service.test.js`, `guest-bookings-rate-limit.test.js`, `hold-adapter.test.js`, `payment-webhook.test.js` |
| 7 | Server-to-Server Security | **Passed*** | **API Key:** Constant-time SHA-256 digest comparison (`verifyApiKey` with `crypto.timingSafeEqual`, supporting multi-key rotation). **Webhook HMAC-SHA256:** Signs `${timestamp}.${eventId}.${rawBody}`, verifies over `req.rawBody` within `+-300s`, enforces atomic replay protection via `payment_events`, and retries with backoff via `webhook_deliveries`. **Ed25519 Service Token:** `@cinema/shared/security/serviceToken.js` signs/verifies `60s` `EdDSA` JWTs checking `iss`, `aud`, `exp`, and `scope`. *(Note: `services/notification` currently enforces `X-API-Key` on routes; the Ed25519 middleware helper is ready in `@cinema/shared`.)* | `packages/shared/test/security.test.js`, `payment-webhook.test.js`, `payment-webhook.integration.test.js`, `services/payment/test/webhook.test.js`, `services/notification/test/emails.test.js` |
| 8 | Server-to-Client Data Hygiene | **Partial** | DTOs strip sensitive columns (`toPublicUser` removes `password_hash`, `guest-bookings` masks email/phone/QR token); `errorHandler.js` hides `5xx` internals and DB parser errors; `Cache-Control: no-store` on `/api/auth/*` and `/api/guest-bookings/*`; `helmet` enabled on `payment` & `guest-bookings`; `app.disable('x-powered-by')` on `payment` & `notification`. **Gap:** `helmet()` is not yet enabled globally in `services/api/src/app.js`. | `http-error.test.js`, `auth-login.test.js`, `services/payment/test/app.test.js`, `services/notification/test/app.test.js` |
| 9 | Configuration Secrets & Dependencies | **Passed** | All secrets stay in `.env` (gitignored), with only `.env.example` committed; mailers redact secrets in error logs (`ticketMailer.js`, `verification.js`); CI enforces `gitleaks/gitleaks-action@v2`, `npm audit --audit-level=high`, and `scripts/scan-dist-secrets.sh client/dist`. | Local scan: `npm audit --audit-level=high` = `0` vulnerabilities; `client/dist` (`60` files) = `0` secret matches |

---

## 3. Comparison of Server-to-Server Security Techniques

CTBS uses distinct authentication mechanisms across its three backend services depending on call direction, payload integrity requirements, and network trust assumptions.

| Comparison Criterion | API Key (`X-API-Key` + SHA-256) | Webhook HMAC-SHA256 | Service Token (Ed25519 / `EdDSA` JWT) |
| --- | --- | --- | --- |
| **Implementation in Repo** | `@cinema/shared/security/apiKey.js`, `services/payment/src/middlewares/internalAuth.js`, `services/notification/src/middlewares/apiKey.js` | `@cinema/shared/security/hmac.js`, `services/payment/src/services/webhookService.js`, `services/api/src/webhooks/webhookAuth.js` | `@cinema/shared/security/serviceToken.js` (`jose`) |
| **Cryptography** | Pre-shared secret; SHA-256 digest + constant-time comparison (`crypto.timingSafeEqual`) | Shared symmetric secret (`WEBHOOK_HMAC_SECRET`); HMAC-SHA256 message authentication code | Asymmetric PKCS8/SPKI key pair; `EdDSA` (Ed25519) digital signature |
| **Sender Authenticity** | Yes (while secret remains confidential) | Yes | Yes (only private-key holder can sign) |
| **Payload Integrity** | **No** (authenticates `x-api-key` header only, does not sign body) | **Yes** (signs raw `req.rawBody` bytes before JSON parsing) | **Yes** for token claims (`iss`, `aud`, `scope`, `exp`); request body is separate unless body hash is added |
| **Replay Protection** | **Not built in** (relies on business-layer `idempotencyKey` / `x-request-id`) | **Two-layer:** `x-webhook-timestamp` window (`+-300s`) + atomic `event_id` deduplication in `payment_events` | **Short-lived window:** `60s` default `exp` TTL minimizes replay exposure |
| **Authorization Granularity** | Coarse (one key typically authorizes a group of internal endpoints) | Scoped to signed webhook event types in payload | **Fine-grained:** carries explicit `aud` (target service) and `scope` (permissions) |
| **Impact of Key Compromise** | Anyone with the key can invoke internal endpoints until rotated | Attacker can forge webhook callbacks (cannot log into user accounts) | Exposing the **public key** at the receiver is safe; compromise only occurs if the issuer's private key leaks |
| **Key Rotation** | Supports `validKeys[]` array for zero-downtime dual-key rotation | Requires synchronized rotation of `WEBHOOK_HMAC_SECRET` (or temporary dual-secret verification) | Scales cleanly via key pairs / JWKS; receivers hold a list of trusted public keys |
| **Operational Overhead & Latency** | Lowest (single SHA-256 hash) | Moderate (preserving `req.rawBody`, HMAC computation + `payment_events` DB insert) | Higher key-management overhead (private/public key lifecycle and NTP clock sync) |
| **Best-Fit Role in CTBS** | Synchronous internal calls inside private Docker/VPC network (`Core -> Payment`, `Core -> Notification`) | Asynchronous HTTP callbacks (`Payment -> Core /api/webhooks/payment`) where payment amounts/booking state must be tamper-proof and idempotent | Multi-cluster or public-network service-to-service calls requiring `aud`/`scope` isolation without sharing symmetric secrets |

### Design Rationale Summary

1. **API Key (`POST /payments`, `POST /api/notifications/emails`):** Uses SHA-256 hashing and iterates over all configured keys with `crypto.timingSafeEqual` to prevent length/prefix timing side-channels while enabling zero-downtime key rotation.
2. **HMAC-SHA256 + Timestamp Window + Deduplication (`POST /api/webhooks/payment`):** Essential because this endpoint transitions bookings from `pending` to `confirmed` and issues QR tickets. A 1-byte tamper in `req.rawBody` returns `401 INVALID_WEBHOOK_SIGNATURE`, stale timestamps beyond `300s` return `401 WEBHOOK_TIMESTAMP_OUT_OF_RANGE`, and duplicate `event_id` deliveries are handled idempotently via `payment_events`.
3. **Ed25519 Service Token (`@cinema/shared/security`):** Standardized as a `60s` asymmetric `EdDSA` token enforcing `aud` and `scope`, ready for cross-cluster or public-cloud deployment.

---

## 4. Verification & Test Execution Summary

Full backend + Docker Compose verification was executed against the integrated baseline (`4ee1696`), and unit/lint/build checks were re-verified on `dev` (`c73cb26`):

| Check | Command / Target DB | Pass | Fail | Skip | Notes |
| --- | --- | ---: | ---: | ---: | --- |
| `@cinema/shared` (Security & Pricing unit) | `npm test -w @cinema/shared` (`dev` `c73cb26`) | 26 | 0 | 0 | Covers HMAC, timing-safe API keys, Ed25519 `aud`/`scope`/`exp`, and pricing |
| Client lint & production build | `npm run lint` & `npm run build -w client` (`dev` `c73cb26`) | — | 0 | — | 0 lint errors (2 pre-existing Fast Refresh warnings in `booking.jsx`); build succeeded in 3.43s |
| `@cinema/api` (PostgreSQL + Coverage) | `DATABASE_URL` (`cinema_api`) + `npm run test:coverage -w @cinema/api` (`4ee1696`) | 120 | 0 | 13 | `src/**` coverage: **89.52% lines** (exceeds `>= 60%`), **88.62% branches**, **71.11% functions**; 13 suites skipped due to module-specific DB env vars |
| `@cinema/payment` (PostgreSQL schema & idempotency) | `PAYMENT_TEST_DATABASE_URL` (`cinema_payment`, `4ee1696`) | 30 | 0 | 0 | All 5 test files passed, including `db.integration.test.js` |
| `@cinema/notification` (Duplicate guard & QR) | `NOTIFICATION_TEST_DATABASE_URL` (`cinema_notification`, `4ee1696`) | 36 | 0 | 0 | All 6 suites passed, including `notifications.integration.test.js` |
| Playwright E2E on Docker Compose | `E2E_DATABASE_URL` (`cinema_api`) — `booking-payment.spec.js` & `guest-flow.spec.js` (`4ee1696`) | 4 | 0 | 0 | Covers seat hold → checkout → HMAC webhook → Mailpit QR email → ticket lookup/cancel & rate limit; `system-setup.spec.js` runs on isolated CI/DB |
| Dependency vulnerability audit | `npm audit --audit-level=high` | — | 0 | — | `found 0 vulnerabilities` across 637 packages |
| Client bundle secret scan | `scripts/scan-dist-secrets.sh` patterns on `client/dist` | 60 files | 0 | 0 | No private keys, JWTs, DB URLs, or secret env vars leaked in `client/dist` |

> **Full CI Coverage:** GitHub Actions (`.github/workflows/ci.yml`) runs `postgres:17` for the `Test` job and brings up the full Docker Compose stack for the `E2E` job (including `system-setup.spec.js`) on every Push and Pull Request targeting `dev` and `main`. Latest `dev` CI run (`51728243532`) passed.

---

## 5. Open Findings & Pre-Production Recommendations

| Severity | Finding | Current Location | Recommendation |
| --- | --- | --- | --- |
| **High** | Cookie-based `/api/auth/refresh` and `/api/auth/logout` endpoints are not yet merged into `dev` | `origin/feature/auth-refresh-token` (`049f48e`; `refresh_tokens` table already in DB) | Complete review, verify `Origin` validation on cookie requests, and merge into `dev` |
| **Medium** | Core API `cors()` is not restricted to `CLIENT_ORIGIN` and global `helmet()` is not mounted | `services/api/src/app.js` | Configure `cors({ origin: clientOrigin })` and `app.use(helmet())` (with tailored CSP for `/docs` Swagger UI and SSR share pages) |
| **Medium** | Router-level rate limits missing for `/api/auth/login`, `/api/showtimes/:id/holds`, `/api/check-in`; Knex lacks `statement_timeout` | `services/api/src/app.js`, `services/api/src/db/knex.js` | Add `express-rate-limit` middleware on sensitive endpoints and configure PostgreSQL query `statement_timeout` |
| **Low** | `services/notification` uses `X-API-Key` only; Ed25519 helper in `@cinema/shared` is not yet wired as route middleware | `services/notification/src/app.js`, `packages/shared/src/security/serviceToken.js` | When deploying across public/multi-cluster networks, mount `verifyServiceToken` middleware enforcing `aud` and `scope` |
