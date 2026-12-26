# Notification service: server-to-server security

This page covers how the notification service checks internal callers, and the tests for
the "server-to-server security" row of spec section 3.1:

> API key compared in constant time, Ed25519 service tokens with `aud`, `scope` and a
> 60-second lifetime, a separate secret per environment. Test: a service token with the
> wrong `aud` gets 401.

The HMAC webhook part of that row (payment service to api) is tested in the api and payment
services. This page is only about calls **into** the notification service.

## How a call is checked

`POST /api/notifications/emails` is the only internal route. Each request goes through these
checks in order, and the body is parsed only after all of them pass:

1. **API key** (`X-API-Key`). The key is compared with every configured key as a SHA-256
   digest using `timingSafeEqual`, with no early exit. Response time does not show the key
   length, how many characters matched, or which key matched.
2. **Service token** (`Authorization: Bearer <jwt>`). This check is on when
   `SERVICE_TOKEN_PUBLIC_KEYS` is set. The token must:
   - be signed with `EdDSA` (Ed25519) by one of the configured public keys. `none`, `HS256`
     and every other algorithm are refused, and keys embedded in the header are ignored;
   - name `cinema-notification` in `aud`;
   - come from an allowed `iss` (`cinema-api` by default);
   - have integer `iat` and `exp`, with `exp - iat <= 60` seconds and `iat` at most 5 seconds
     in the future;
   - not be expired;
   - carry the `notifications:send` scope.
3. **JSON body** (100 kB limit) and template validation.

Every refused token gets the same `401 SERVICE_TOKEN_INVALID` body and a `WWW-Authenticate:
Bearer` header, so a caller cannot tell which check failed. A token that is valid in every
other way but lacks the scope gets `403 SERVICE_TOKEN_SCOPE`.

The api service signs a **new** token for every request (`services/api/src/notifications/headers.js`).
A leaked token is therefore useful for at most one minute, and only against this service.

## Configuration

| Service | Variable | Default | Purpose |
| --- | --- | --- | --- |
| api | `SERVICE_TOKEN_PRIVATE_KEY` | none | Ed25519 private key (PKCS8 PEM) that signs the tokens. Without it, only the API key is sent. |
| api | `SERVICE_TOKEN_ISSUER` | `cinema-api` | `iss` of the tokens. |
| api | `NOTIFICATION_SERVICE_TOKEN_AUDIENCE` | `cinema-notification` | `aud` of the tokens. |
| notification | `SERVICE_TOKEN_PUBLIC_KEYS` | none | Ed25519 public keys (SPKI PEM), comma-separated. When empty, tokens are not checked and a warning is logged at startup. |
| notification | `SERVICE_TOKEN_AUDIENCE` | `cinema-notification` | Audience this service accepts. |
| notification | `SERVICE_TOKEN_ISSUERS` | `cinema-api` | Allowed `iss` values, comma-separated. |

PEM values may be written on one line with literal `\n`, which is what `.env` files and
hosting dashboards need. The api refuses to start if the private key is not Ed25519. The
notification service refuses to start if a public key is not Ed25519.

Create a separate pair for every environment (local, CI, staging, production):

```bash
npm run service-token:keys -w @cinema/notification
```

The command prints two lines. Put `SERVICE_TOKEN_PRIVATE_KEY` in the api environment and
`SERVICE_TOKEN_PUBLIC_KEYS` in the notification environment. Never commit the private key.

To rotate the signing key:

1. Add the new public key next to the old one in `SERVICE_TOKEN_PUBLIC_KEYS`.
2. Switch the api to the new private key.
3. Remove the old public key.

## Test results

Run the tests with:

```bash
npm run test:security -w @cinema/notification
node --test services/api/test/notification-service-token.test.js services/api/test/notification-s2s.contract.test.js
```

| Spec 3.1 check | Test file | Result |
| --- | --- | --- |
| No API key, or an empty one, gets 401 `API_KEY_MISSING` | `services/notification/test/security-api-key.test.js` | Pass |
| Wrong keys and near misses (last character changed, prefix, longer key, upper case, base64) get 401, with the same body and no echo of the key | same | Pass |
| A key sent as a Bearer token, in the query string or in the body is ignored | same | Pass |
| A rotated-out key stops working, and both keys work during rotation | same | Pass |
| Unauthenticated bodies are never parsed: bad JSON or a 200 kB body gets 401, not 400 or 413 | same | Pass |
| A valid token from the shared `signServiceToken` helper is accepted | `services/notification/test/security-service-token-claims.test.js` | Pass |
| The API key and the token are both required | same | Pass |
| **Wrong `aud`** (`cinema-payment`, `cinema-client`, different case, a list without this service, missing) gets **401** | same | Pass |
| Issuer not allowed, or missing, gets 401 | same | Pass |
| Missing or wrong scope gets 403 `SERVICE_TOKEN_SCOPE`; a wider scope is accepted | same | Pass |
| A token signed with another environment's key gets 401 | same | Pass |
| Signing key rotation: old and new keys work together, and the old key fails once removed | same | Pass |
| A token is accepted at 0, 30 and 59 s, and **expired** at 60 s, 61 s and 1 h gets **401** | `services/notification/test/security-service-token-forgery.test.js` | Pass |
| A lifetime over 60 s (61 s, 5 min, 1 day) gets 401 even before it expires | same | Pass |
| Missing `exp` or `iat`, or a non-integer time, gets 401 | same | Pass |
| `iat` in the future gets 401, apart from 5 s of clock skew | same | Pass |
| `alg: none` and HS256 signed with the public key (key confusion) get 401 | same | Pass |
| A tampered payload, a swapped signature, an attacker key embedded as `jwk`, malformed tokens and a `Basic` scheme get 401 | same | Pass |
| The api sends a fresh 60 s EdDSA token with the right `aud`, `iss` and scope from both email clients, and errors never contain the key or the token | `services/api/test/notification-service-token.test.js` | Pass |
| The real api clients pass the real notification guards; a wrong audience, wrong issuer, staging key, missing key or wrong API key gets 401 and no email is sent | `services/api/test/notification-s2s.contract.test.js` | Pass |

## Accepted risks

- A token can be replayed within its 60 seconds, because there is no `jti` store. This is
  acceptable for this route: every email carries an idempotency key, so a replayed request
  cannot send the same email twice.
- Service tokens are optional so that local setups keep working with the API key alone.
  Deployed environments should always set both keys. The notification service logs a
  warning at startup when tokens are off.
