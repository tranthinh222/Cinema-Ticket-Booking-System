# Báo cáo Bảo mật & So sánh Kỹ thuật Server-to-Server

- **Hệ thống:** Cinema Ticket Booking System (CTBS)
- **Task:** CTBS-137 — Tài liệu mô-đun & Báo cáo bảo mật (Mục 3.1 + Server-to-Server)
- **Thời điểm đánh giá:** 2026-12-25 (trên nhánh `dev`, commit gốc `4ee1696`)
- **Tài liệu liên quan:**
  - [Đặc tả kiểm thử phân quyền & IDOR](authorization-idor-testing.md)
  - [Thiết kế CSDL](database-design.md)
  - [Gói dùng chung `@cinema/shared`](../packages/shared/README.md)
  - [Core API `@cinema/api`](../services/api/README.md)
  - [Payment Service `@cinema/payment`](../services/payment/README.md)
  - [Notification Service `@cinema/notification`](../services/notification/README.md)

---

## 1. Tổng quan kiến trúc bảo mật & Ranh giới tin cậy

Hệ thống được tách thành **1 SPA React (`client`)** và **3 dịch vụ Express độc lập** (`api`, `payment`, `notification`), mỗi dịch vụ sở hữu cơ sở dữ liệu PostgreSQL riêng (`cinema_api`, `cinema_payment`, `cinema_notification`) và không chia sẻ kết nối DB trực tiếp. Các tiện ích bảo mật server-to-server dùng chung được đóng gói tại `@cinema/shared/security`.

### 1.1 Sơ đồ ranh giới tin cậy & luồng xác thực liên dịch vụ

```mermaid
sequenceDiagram
  autonumber
  actor User as "Khách hàng (Browser SPA)"
  participant API as "Core API (@cinema/api)"
  participant Pay as "Payment Service (@cinema/payment)"
  participant Notif as "Notification Service (@cinema/notification)"

  User->>API: "POST /api/bookings (JWT Bearer 15p hoặc Guest Hold Token)"
  API->>Pay: "POST /payments (x-api-key + x-request-id)"
  Note over Pay: "SHA-256 + timingSafeEqual đối chiếu INTERNAL_API_KEY_HASH"
  Pay-->>API: "201 { transaction, checkoutUrl } (checkout HMAC token)"
  API-->>User: "201 { booking, payment.checkout_url }"

  User->>Pay: "Hoàn tất thanh toán (kiểm tra checkout token & ALLOWED_RETURN_ORIGINS)"
  Pay->>API: "POST /api/webhooks/payment (x-webhook-signature, x-webhook-timestamp, x-webhook-id)"
  Note over API: "Verify HMAC-SHA256 trên req.rawBody (cửa sổ +-300s) + chống phát lại payment_events"
  API->>Notif: "POST /api/notifications/emails (X-API-Key, type=e_ticket, idempotencyKey)"
  Note over Notif: "SHA-256 + timingSafeEqual đối chiếu API keys + idempotency"
  Notif-->>API: "202 / 200 Đã xếp lịch gửi vé QR"
  Pay-->>User: "303 Redirect -> returnUrl (trong ALLOWED_RETURN_ORIGINS)"
```

### 1.2 Quy ước trạng thái đánh giá

- **Passed:** Cơ chế đã triển khai đầy đủ trong mã nguồn trên `dev` và có test tự động kiểm chứng.
- **Partial:** Đã triển khai phần cốt lõi nhưng còn một số điểm cần siết chặt thêm trên tầng app/route hoặc môi trường triển khai.
- **Pending:** Mới có hạ tầng/thư viện hoặc đang nằm trên nhánh khác, chưa merge hoàn chỉnh vào `dev`.

---

## 2. Kết quả kiểm thử bảo mật theo Mục 3.1 của đặc tả

| # | Hạng mục (Mục 3.1) | Trạng thái | Biện pháp đã triển khai trong mã nguồn | Bằng chứng kiểm thử |
| --- | --- | --- | --- | --- |
| 1 | Xác thực bằng JWT | **Passed** | `signAccessToken` / `verifyAccessToken` (`services/api/src/auth/tokens.js`) dùng thuật toán `HS256` cố định, hạn `15 phút` (`ACCESS_TOKEN_TTL_SECONDS = 900`), khóa `JWT_ACCESS_SECRET` bắt buộc `>= 32 byte` (`services/api/src/config/env.js`), kiểm tra chữ ký, `iss`, `aud`, `exp`, `requiredClaims: ['sub', 'iat', 'exp']`. SPA chỉ giữ access token trong bộ nhớ. | `auth-tokens.test.js`, `auth-token-verify.test.js`, `authenticate.test.js`, `auth-login.test.js` |
| 2 | Refresh token | **Pending** | Schema `refresh_tokens` (`token_hash` SHA-256, `family_id`, `previous_token_id` `UNIQUE`, `revoked_at`) đã tạo trong migration `20261204000100_create_refresh_tokens_and_user_tokens.js`. Endpoint cookie `HttpOnly`/`Secure`/`SameSite=Strict` xoay vòng (`/api/auth/refresh`, `/api/auth/logout`) đang phát triển ở nhánh `feature/auth-refresh-token`, chưa merge vào `dev`. | Đã kiểm tra schema & ràng buộc DB; chưa có test HTTP trên `dev` |
| 3 | Phân quyền & IDOR | **Passed** | Kiểm tra ở server qua `authenticate`, `authorize(roles)`, `scopeToCinema` (`services/api/src/middlewares/`), `holdAdapter.js` kiểm tra chủ sở hữu hold (`403 HOLD_FORBIDDEN`), `guest-bookings/store.js` chỉ truy vấn `whereNull('b.user_id')` và đối chiếu SĐT bằng `timingSafeEqual`. | `authorization-idor.integration.test.js`, `scope-to-cinema.test.js`, `admin-writes.test.js`, `hold-adapter.test.js` ([chi tiết](authorization-idor-testing.md)) |
| 4 | Injection & XSS | **Passed** | Mọi truy vấn CSDL qua Knex dùng tham số ràng buộc; danh sách phim lọc/sắp xếp theo whitelist; toàn bộ input kiểm chứng bằng Zod `.strict()`. React tự escape output; trang chia sẻ SSR (`services/api/src/movie-catalog/share-page.js`) thoát HTML (`escapeHtml`), chỉ nhận poster `https:`, kèm CSP `default-src 'none'`; email (`services/notification/src/templates/index.js`) thoát HTML và không in raw `qr_token` ra văn bản. | `movie-catalog.unit.test.js`, `admin-writes.test.js`, `services/notification/test/templates.test.js` |
| 5 | CSRF & CORS | **Partial** | API chính dùng header `Authorization: Bearer` (không tự động gửi theo cookie) nên miễn nhiễm CSRF truyền thống. `services/payment` kiểm tra `returnUrl` theo `ALLOWED_RETURN_ORIGINS` (chống open redirect) và đặt Helmet CSP `form-action`. **Giới hạn:** `services/api/src/app.js` đang dùng `cors()` mặc định thay vì giới hạn theo `CLIENT_ORIGIN`; kiểm tra `Origin` cho cookie refresh thuộc nhánh refresh token đang chờ merge. | `services/payment/test/payments.test.js`, `services/payment/test/app.test.js` |
| 6 | Denial of Service (DoS) | **Partial** | Khóa tài khoản `15 phút` sau `5` lần đăng nhập sai (`423 ACCOUNT_LOCKED`, `Retry-After` trong `auth/service.js`); giới hạn tra cứu/hủy vé khách vãng lai `5 req / 60s` theo IP và mã đơn (`429 GUEST_BOOKING_RATE_LIMIT` trong `guest-bookings/rate-limit.js`); giới hạn body `100kb` ở `payment` & `notification`; phân trang tối đa `limit <= 100` (`paginate.js`); timeout `5000ms` (`AbortSignal.timeout`) khi Core gọi `payment` và `notification`; `seat_holds` hết hạn 10 phút và giới hạn số ghế. **Giới hạn:** Chưa gắn rate limiter riêng cho `/auth/login`, giữ ghế, soát vé và chưa cấu hình PostgreSQL `statement_timeout` trên `services/api/src/db/knex.js`. | `auth-service.test.js`, `guest-bookings-rate-limit.test.js`, `hold-adapter.test.js`, `payment-webhook.test.js` |
| 7 | Bảo mật server-to-server | **Passed*** | **API Key:** So sánh digest SHA-256 hằng thời gian (`verifyApiKey` với `crypto.timingSafeEqual`, hỗ trợ xoay vòng nhiều key). **Webhook HMAC-SHA256:** Ký `${timestamp}.${eventId}.${rawBody}`, xác thực trên `req.rawBody`, cửa sổ `+-300s`, chống phát lại nguyên tử qua `payment_events` và retry backoff qua `webhook_deliveries`. **Ed25519 Service Token:** Thư viện `@cinema/shared/security/serviceToken.js` ký/xác thực JWT `EdDSA` hạn `60s`, kiểm tra `iss`, `aud`, `exp`, `scope`. *(Lưu ý: `services/notification` hiện đang bảo vệ route bằng `X-API-Key`; middleware Ed25519 đã sẵn sàng ở `@cinema/shared`.)* | `packages/shared/test/security.test.js`, `payment-webhook.test.js`, `payment-webhook.integration.test.js`, `services/payment/test/webhook.test.js`, `services/notification/test/emails.test.js` |
| 8 | Dữ liệu từ server đến client | **Partial** | DTO lọc trường nhạy cảm (`toPublicUser` loại bỏ `password_hash`, `guest-bookings` ẩn email/SĐT/QR token); `errorHandler.js` che chi tiết lỗi `5xx` và lỗi parser DB; `Cache-Control: no-store` trên `/api/auth/login` và `/api/guest-bookings/*`; `helmet` bật ở `payment` & `guest-bookings`; `app.disable('x-powered-by')` ở `payment` & `notification`. **Giới hạn:** `helmet()` chưa bật toàn cục trong `services/api/src/app.js`. | `http-error.test.js`, `auth-login.test.js`, `services/payment/test/app.test.js`, `services/notification/test/app.test.js` |
| 9 | Bí mật cấu hình & thư viện | **Passed** | Toàn bộ bí mật nằm ở `.env` (được `.gitignore`), chỉ commit `.env.example`; mailer che khóa khi log lỗi (`ticketMailer.js`, `verification.js`); CI chạy `gitleaks/gitleaks-action@v2`, `npm audit --audit-level=high` và `scripts/scan-dist-secrets.sh client/dist`. | Quét local: `npm audit --audit-level=high` = `0` lỗ hổng; quét bundle `client/dist` (`60` file) = `0` chuỗi bí mật |

---

## 3. So sánh các kỹ thuật bảo mật Server-to-Server

Trong hệ thống CTBS, giao tiếp giữa 3 dịch vụ backend sử dụng các cơ chế khác nhau tùy vào hướng gọi, yêu cầu toàn vẹn payload và mức độ tin cậy của môi trường truyền.

| Tiêu chí so sánh | API Key (`X-API-Key` + SHA-256) | Webhook HMAC-SHA256 | Service Token (Ed25519 / `EdDSA` JWT) |
| --- | --- | --- | --- |
| **Triển khai trong repo** | `@cinema/shared/security/apiKey.js`, `services/payment/src/middlewares/internalAuth.js`, `services/notification/src/middlewares/apiKey.js` | `@cinema/shared/security/hmac.js`, `services/payment/src/services/webhookService.js`, `services/api/src/webhooks/webhookAuth.js` | `@cinema/shared/security/serviceToken.js` (`jose`) |
| **Loại mật mã** | Khóa bí mật chia sẻ trước; băm SHA-256 + so sánh hằng thời gian (`timingSafeEqual`) | Khóa đối xứng (`WEBHOOK_HMAC_SECRET`); mã xác thực thông điệp HMAC-SHA256 | Khóa bất đối xứng cặp khóa PKCS8/SPKI; chữ ký số `EdDSA` (Ed25519) |
| **Chống giả mạo người gửi** | Có (nếu giữ bí mật khóa) | Có | Có (chỉ bên giữ private key mới ký được) |
| **Bảo vệ toàn vẹn payload** | **Không** (chỉ xác thực header `x-api-key`, không ký body) | **Có** (ký trực tiếp `req.rawBody` trước khi parse JSON) | **Có** với claims trong token (`iss`, `aud`, `scope`, `exp`); body tách riêng trừ khi gắn hash body |
| **Chống phát lại (Anti-replay)** | **Không tự có** (cần thêm `idempotencyKey` ở lớp nghiệp vụ) | **Có 2 lớp:** cửa sổ thời gian `x-webhook-timestamp` (`+-300s`) + khử trùng nguyên tử theo `event_id` trong `payment_events` | **Có giới hạn ngắn:** hạn `exp` mặc định `60s`, giảm tối đa cửa sổ tái sử dụng |
| **Phân quyền chi tiết** | Thô (một key thường mở cả nhóm endpoint nội bộ) | Theo loại sự kiện trong payload đã ký | **Rất tốt:** mang `aud` (đích nhận) và `scope` (quyền cụ thể) |
| **Ảnh hưởng nếu lộ khóa** | Bên ngoài gọi giả lập được mọi request mang key cho tới khi thu hồi | Kẻ tấn công có thể giả mạo webhook (nhưng **không** dùng khóa webhook để đăng nhập tài khoản) | Lộ **public key** tại dịch vụ nhận không gây mất an toàn; chỉ rủi ro nếu lộ private key ở bên phát hành |
| **Xoay vòng khóa (Rotation)** | Hỗ trợ mảng nhiều key (`validKeys[]`) để chạy song song key cũ/mới rồi gỡ key cũ | Yêu cầu đổi đồng bộ `WEBHOOK_HMAC_SECRET` giữa hai dịch vụ (hoặc hỗ trợ 2 secret tạm thời) | Dễ mở rộng theo key pair / JWKS; bên nhận chỉ cần giữ danh sách public key hợp lệ |
| **Chi phí vận hành & độ trễ** | Thấp nhất (chỉ 1 phép băm SHA-256) | Trung bình (giữ `req.rawBody`, ký/xác thực HMAC + lưu bảng `payment_events`) | Cao hơn về quản lý khóa (quản lý cặp khóa riêng/công khai và đồng bộ đồng hồ NTP) |
| **Vai trò phù hợp nhất trong CTBS** | Giao tiếp nội bộ đồng bộ trong mạng riêng Docker/Private (`Core -> Payment`, `Core -> Notification`) | Sự kiện bất đồng bộ qua HTTP (`Payment -> Core /api/webhooks/payment`), cần đảm bảo tiền/trạng thái đơn không bị sửa hay phát lại | Khi tách mạng đa cụm hoặc nhiều microservice gọi chéo cần giới hạn quyền theo `aud`/`scope` và không muốn chia sẻ secret đối xứng cho bên nhận |

### Tóm tắt lựa chọn thiết kế

1. **Dùng API Key cho lời gọi đồng bộ nội bộ (`POST /payments`, `POST /api/notifications/emails`)** kết hợp băm SHA-256 và duyệt toàn bộ danh sách key bằng `crypto.timingSafeEqual` để tránh rò rỉ độ dài/tiền tố khóa qua timing side-channel, đồng thời vẫn cho phép zero-downtime key rotation.
2. **Bắt buộc dùng HMAC-SHA256 + cửa sổ thời gian + bảng khử trùng cho webhook thanh toán (`POST /api/webhooks/payment`)** vì đây là endpoint quyết định chuyển trạng thái đơn từ `pending` sang `confirmed` và phát hành vé QR: mọi chỉnh sửa dù 1 byte trên `req.rawBody` đều bị từ chối với `401 INVALID_WEBHOOK_SIGNATURE`, mọi request trễ quá `300s` bị từ chối với `401 WEBHOOK_TIMESTAMP_OUT_OF_RANGE`, và các lần gửi lại cùng `event_id` được xử lý idempotent qua `payment_events`.
3. **Chuẩn hóa sẵn Ed25519 Service Token (`@cinema/shared/security`)** làm lớp bảo mật nâng cao (hạn 60 giây, kiểm tra chặt `alg: 'EdDSA'`, `aud`, `scope`) để sẵn sàng áp dụng cho các kết nối nội bộ qua mạng công cộng khi triển khai đa vùng/cloud.

---

## 4. Tổng hợp kết quả kiểm thử & rà soát thực tế

Các kết quả dưới đây được chạy trực tiếp trên nhánh `docs/ctbs-137-security-report` (tách từ `dev` `4ee1696`) với stack Docker Compose (`postgres:17`, `mailpit`, `api`, `payment`, `notification`) đang chạy thật ở local.

| Hạng mục kiểm tra | Lệnh / Biến DB | Pass | Fail | Skip | Ghi chú kết quả |
| --- | --- | ---: | ---: | ---: | --- |
| `@cinema/shared` (Security & Pricing unit) | `npm test -w @cinema/shared` | 26 | 0 | 0 | Phủ HMAC, API key timing-safe, Ed25519 `aud`/`scope`/`exp` và tính giá |
| `@cinema/api` (PostgreSQL + Coverage) | `DATABASE_URL` (`cinema_api`) + `npm run test:coverage -w @cinema/api` | 120 | 0 | 13 | Coverage `src/**`: **89.52% lines** (đạt `>= 60%`), **88.62% branches**, **71.11% functions**; 13 suite DB của module khác skip do yêu cầu biến DB chuyên biệt riêng |
| `@cinema/payment` (gồm PostgreSQL schema & idempotency) | `PAYMENT_TEST_DATABASE_URL` (`cinema_payment`) + `npm test -w @cinema/payment` | 30 | 0 | 0 | Chạy đủ 5 file test kể cả `db.integration.test.js` |
| `@cinema/notification` (gồm PostgreSQL duplicate guard & QR) | `NOTIFICATION_TEST_DATABASE_URL` (`cinema_notification`) + `npm test -w @cinema/notification` | 36 | 0 | 0 | Chạy đủ 6 suite kể cả `notifications.integration.test.js` |
| Playwright E2E trên Docker Compose | `E2E_DATABASE_URL` (`cinema_api`) — `booking-payment.spec.js` & `guest-flow.spec.js` | 4 | 0 | 0 | Phủ chọn ghế → đặt vé → cổng thanh toán → webhook HMAC → email QR Mailpit → tra cứu/hủy vé & rate limit; `system-setup.spec.js` chỉ chạy trên DB riêng / CI (`cinema_system_setup_e2e`) |
| Kiểm tra lỗ hổng phụ thuộc | `npm audit --audit-level=high` | — | 0 | — | `found 0 vulnerabilities` (trên 637 packages) |
| Quét bí mật bundle client (`client/dist`) | `npm run build -w client` + 9 regex trong `scripts/scan-dist-secrets.sh` | 60 files | 0 | 0 | Không phát hiện khóa riêng tư, JWT, DB URL hay biến môi trường bí mật trong `client/dist` |

> **Chạy đầy đủ mọi suite ở CI:** GitHub Actions (`.github/workflows/ci.yml`) dựng `postgres:17` cho job `Test` và khởi động toàn bộ Docker Compose cho job `E2E` (chạy cả `system-setup.spec.js`) trên mọi Pull Request vào `dev` và `main`.

---

## 5. Phát hiện tồn đọng & khuyến nghị siết chặt trước triển khai production

| Mức độ | Phát hiện | Vị trí hiện tại | Khuyến nghị khắc phục |
| --- | --- | --- | --- |
| **Cao** | Endpoint `/api/auth/refresh` và `/api/auth/logout` dùng cookie xoay vòng chưa được merge vào `dev` | Nhánh `feature/auth-refresh-token` (bảng `refresh_tokens` đã có trong DB) | Hoàn tất review, kiểm tra `Origin` trên request cookie và merge vào `dev` |
| **Trung bình** | `cors()` ở Core API chưa giới hạn theo `CLIENT_ORIGIN` và chưa gắn `helmet()` toàn cục | `services/api/src/app.js` | Cấu hình `cors({ origin: clientOrigin })` và `app.use(helmet())` (tùy chỉnh CSP riêng cho Swagger `/docs` và trang share) |
| **Trung bình** | Chưa gắn rate limit ở mức router cho `/api/auth/login`, `/api/showtimes/:id/holds`, `/api/check-in` và chưa đặt `statement_timeout` trên Knex | `services/api/src/app.js`, `services/api/src/db/knex.js` | Thêm middleware `express-rate-limit` cho các route nhạy cảm và thiết lập timeout truy vấn PostgreSQL |
| **Thấp** | `services/notification` dùng `X-API-Key`; helper Ed25519 ở `@cinema/shared` chưa được gắn làm middleware trên route | `services/notification/src/app.js`, `packages/shared/src/security/serviceToken.js` | Khi triển khai tách cụm qua Internet, bổ sung middleware `verifyServiceToken` kiểm tra `aud` và `scope` |
