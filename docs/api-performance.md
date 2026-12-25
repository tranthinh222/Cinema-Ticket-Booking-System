# Báo cáo thiết kế API, Bảo mật DoS và Hiệu năng toàn bộ Core API (`services/api`)

Tài liệu này tổng hợp quy ước thiết kế API, trích đoạn OpenAPI 3.1, cấu hình Knex/`pino-http`, phòng thủ DoS/rate-limit, rà soát N+1 & chỉ mục cho **toàn bộ `services/api`**, cùng kết quả benchmark HTTP và `EXPLAIN (ANALYZE, BUFFERS)`.

---

## 1. Quy ước thiết kế API & hạ tầng `services/api`

- **Stack**: Express 5, Knex + PostgreSQL 17, Zod v4, JWT (`jose`), `pino` + `pino-http`, OpenAPI 3.1 (`@asteasolutions/zod-to-openapi`).
- **Logging có cấu trúc (`pino-http`)**:
  - Tự sinh hoặc truyền tiếp header `x-request-id` (đồng bộ với `services/payment`).
  - Tự ẩn header nhạy cảm: `req.headers.authorization`, `req.headers["x-hold-token"]`.
  - Mức log điều khiển bằng `LOG_LEVEL` (mặc định `info`; tự chuyển `silent` khi `NODE_ENV=test`).
- **Cấu hình Knex (`services/api/knexfile.js`)**:
  - Connection pool: `development` (0–10), `test` (0–5), `production` (2–20).
  - Chống truy vấn treo: `pool.afterCreate` thiết lập `SET statement_timeout = 5000` (5 giây, ghi đè qua `DB_STATEMENT_TIMEOUT_MS`).
- **Chuẩn lỗi HTTP thống nhất**: mọi lỗi nghiệp vụ ném `HttpError(status, message, { code, headers })`, trả JSON `{ error, code }`:
  - `400 VALIDATION_ERROR`: dữ liệu sai schema Zod (strict object).
  - `401 AUTH_REQUIRED` / `INVALID_TOKEN`: thiếu hoặc sai Bearer JWT.
  - `403 FORBIDDEN`: sai vai trò (`role`) hoặc tài khoản `manager`/`staff` chưa gán rạp.
  - `404 SHOWTIME_NOT_FOUND` / `TICKET_NOT_FOUND`: không tồn tại hoặc **thuộc rạp khác** (ẩn IDOR).
  - `409 SHOWTIME_OVERLAP` / `SEATS_UNAVAILABLE` / `ALREADY_CHECKED_IN` / `TICKET_CANCELLED` / `SHOWTIME_ENDED`: xung đột trạng thái hoặc cạnh tranh đồng thời.
  - `413`: payload JSON vượt `100kb`.
  - `422 FORMAT_NOT_SUPPORTED` / `STARTS_IN_PAST`: vi phạm quy tắc nghiệp vụ phòng chiếu/thời gian.
  - `429 RATE_LIMITED` / `AUTH_RATE_LIMITED` / `HOLD_RATE_LIMITED` / `CHECK_IN_RATE_LIMITED`: kèm `RateLimit-*` và `Retry-After`.
- **Chống race condition & deadlock**:
  - **Lập lịch suất chiếu**: khóa dòng `rooms` bằng `FOR UPDATE` trước khi kiểm tra giao nhau (giữ khoảng trống `TURNAROUND_MINUTES = 15` phút).
  - **Giữ ghế**: khóa các dòng `showtime_seats` theo thứ tự tăng dần `seat_id` (`orderBy('seat_id').forUpdate()`), tất cả hoặc không (all-or-nothing), chỉ lưu SHA-256 hash của `hold_token`.
  - **Soát vé QR**: khóa dòng `tickets` bằng `forUpdate('t')` để hai cổng quét đồng thời không thể cùng cho 1 vé vào phòng.
  - **Hết hạn giữ ghế không cần cron**: trạng thái ghế hiệu lực (`EFFECTIVE_STATUS`) tự coi ghế `held` đã quá `expires_at` hoặc có `released_at` là `available`.
  - **Chuyển vòng đời suất chiếu tự động**: khi đọc/liệt kê suất chiếu, `syncLifecycleStatuses()` tự đẩy `on_sale` quá `starts_at` → `started` và `on_sale`/`started` quá `ends_at` → `completed`.

---

## 2. Trích đoạn OpenAPI 3.1

Tài liệu đầy đủ được sinh tự động tại `GET /openapi.json` và hiển thị bằng Swagger UI tại `GET /docs/`.

```json
{
  "openapi": "3.1.0",
  "paths": {
    "/api/showtimes": {
      "get": {
        "tags": ["Showtimes"],
        "summary": "List showtimes (public)",
        "parameters": [
          { "name": "movie_id", "in": "query", "schema": { "type": "integer" } },
          { "name": "cinema_id", "in": "query", "schema": { "type": "integer" } },
          { "name": "format", "in": "query", "schema": { "enum": ["2D", "3D", "IMAX"] } },
          { "name": "status", "in": "query", "schema": { "enum": ["scheduled", "on_sale", "started", "completed", "cancelled"] } },
          { "name": "from", "in": "query", "schema": { "type": "string", "format": "date-time" } },
          { "name": "to", "in": "query", "schema": { "type": "string", "format": "date-time" } }
        ]
      },
      "post": {
        "tags": ["Showtimes"],
        "security": [{ "bearerAuth": [] }],
        "summary": "Schedule a showtime",
        "responses": { "201": {}, "409": { "description": "SHOWTIME_OVERLAP" }, "422": { "description": "FORMAT_NOT_SUPPORTED / STARTS_IN_PAST" } }
      }
    },
    "/api/showtimes/{id}/attendees": {
      "get": {
        "tags": ["Showtimes"],
        "security": [{ "bearerAuth": [] }],
        "summary": "List confirmed active attendees and check-in counts for a showtime",
        "responses": { "200": {}, "401": {}, "403": {}, "404": { "description": "SHOWTIME_NOT_FOUND" } }
      }
    },
    "/api/showtimes/{id}/seats": {
      "get": { "tags": ["Seat holds"], "summary": "Seat map of a showtime with live status (public)" }
    },
    "/api/showtimes/{id}/holds": {
      "post": {
        "tags": ["Seat holds"],
        "summary": "Hold up to 8 seats for 10 minutes (guest or signed-in)",
        "responses": { "201": {}, "409": { "description": "SHOWTIME_NOT_ON_SALE / SEATS_UNAVAILABLE" }, "429": {} }
      }
    },
    "/api/check-in": {
      "post": {
        "tags": ["Check-in"],
        "security": [{ "bearerAuth": [] }],
        "summary": "Check in a ticket (mark it as used)",
        "responses": { "200": {}, "404": { "description": "TICKET_NOT_FOUND" }, "409": { "description": "ALREADY_CHECKED_IN / TICKET_CANCELLED / SHOWTIME_ENDED" }, "429": {} }
      }
    }
  }
}
```

---

## 3. Phòng chống Denial of Service (DoS) & Rate Limit toàn API

| Lớp bảo vệ | Cấu hình mặc định | Cơ chế / File |
| --- | --- | --- |
| Giới hạn toàn cục `/api` | `300` req / `60s` / IP | `src/middlewares/rateLimit.js` (chạy **trước** `express.json()` và DB) |
| Đăng nhập / Đăng ký / Xác thực | `40` req / `15m` / IP | `src/middlewares/rateLimit.js` (`AUTH_RATE_LIMITED`) |
| Giữ ghế `POST /api/showtimes/:id/holds` | `30` req / `60s` / IP | `src/middlewares/rateLimit.js` (`HOLD_RATE_LIMITED`) |
| Soát vé `/api/check-in*` | `120` req / `60s` / IP | `src/middlewares/rateLimit.js` (`CHECK_IN_RATE_LIMITED`) |
| Tra cứu/hủy vé khách | `5` req / `60s` / IP + code | `src/guest-bookings/rate-limit.js` (có sẵn) |
| Giới hạn số ghế mỗi phiên giữ | Tối đa `8` ghế/request | `src/seat-holds/schemas.js` (`MAX_SEATS_PER_HOLD = 8`) |
| Giới hạn kích thước JSON body | Tối đa `100kb` → `413` | `src/app.js` (`express.json({ limit: '100kb' })`) |
| Giới hạn thời gian câu lệnh DB | `5000 ms` | `knexfile.js` (`statement_timeout`) |
| Giới hạn bộ nhớ Map rate limiter | Tối đa `50.000` key, sweep định kỳ | `src/middlewares/rateLimit.js` (`maxKeys`) |

> Thiết kế in-memory phù hợp cho 1 instance (Render free tier). Khi mở rộng nhiều replica cần chuyển bộ đếm sang Redis dùng chung.

---

## 4. Rà soát tránh N+1 & Chỉ mục PostgreSQL trên toàn bộ `services/api`

| Module | Endpoint chính | Tránh N+1? | Chỉ mục DB đang dùng |
| --- | --- | --- | --- |
| `movie-catalog` | `GET /api/movies`, `/movies/autocomplete` | Đạt — `attachGenres()` batch bằng `whereIn` (cố định 2 query) | `movies_status_release_date_idx`, `movies_title_trgm_idx` (GIN trigram), `movie_genres_genre_id_idx` |
| `cinema` & `catalog` | `GET /api/cinemas`, `/ticket-prices`, `/combos` | Đạt — 1 query phân trang + `count(*)` | `cinemas(city)`, unique key trên `rooms` / `seats` / `ticket_prices` |
| `showtimes` & `seat-holds` | `GET /api/showtimes`, `/showtimes/:id/seats`, `/attendees` | Đạt — 1 câu `JOIN` duy nhất (không N+1) | **6 index mới** từ `20261225000000_add_showtime_indexes.js` |
| `customer-bookings` | `GET /api/bookings/mine` | Đạt — 1 `JOIN` + batch `whereIn` ghế + `Map.groupBy` | `bookings_user_id_created_at_idx` |
| `admin-bookings` | `GET /api/admin/bookings`, `/:id` | Đạt — 1 `JOIN` (list) / 3 query cố định (detail) | `bookings_showtime_id_idx`, `bookings_status_idx` |
| `reports` | `GET /api/reports/sales` | Đạt — 1 câu SQL CTE tổng hợp toàn bộ | `tickets_one_active_per_seat`, `bookings_showtime_id_idx`, `payment_events_booking_id_idx` |
| Toàn cục | Mọi endpoint Core API | — | Knex pool + `statement_timeout = 5000ms` + `rateLimit` + `100kb` JSON cap |

6 chỉ mục được thêm trong migration `20261225000000_add_showtime_indexes.js`:
1. `showtimes_room_id_starts_at_idx (room_id, starts_at) WHERE status <> 'cancelled'`
2. `showtimes_status_starts_at_idx (status, starts_at)`
3. `showtimes_movie_id_starts_at_idx (movie_id, starts_at)`
4. `showtimes_cinema_id_starts_at_idx (cinema_id, starts_at)`
5. `seat_holds_showtime_id_idx (showtime_id)`
6. `showtime_seats_hold_id_idx (hold_id) WHERE hold_id IS NOT NULL`

---

## 5. Cách chạy Benchmark toàn API & `EXPLAIN ANALYZE`

```powershell
# 1. Cửa sổ 1 — Tắt rate limit khi đo throughput thô
cd d:\Cinema-Ticket-Booking-System\services\api
$env:DB_PASSWORD="postgres"         # sửa đúng theo .env của bạn
$env:RATE_LIMIT_DISABLED="true"
npm run migrate:latest
npm run dev

# 2. Cửa sổ 2 — Đo toàn bộ API (public + auth) + EXPLAIN ANALYZE
cd d:\Cinema-Ticket-Booking-System\services\api
node scripts/benchmark-api.mjs `
  --base http://localhost:3000 `
  --showtime 1 `
  --concurrency 20 `
  --requests 200 `
  --email admin@cinema.local `
  --password 'Cinema@123' `
  --db "postgres://postgres:postgres@localhost:5432/cinema_api"
```

### Bảng kết quả đo HTTP (200 requests, 20 kết nối đồng thời, `RATE_LIMIT_DISABLED=true`)

| Endpoint | Mục tiêu p95 | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | RPS | Status | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET /api/health` | *(tham chiếu)* | 16.9 | **52.2** | 59.4 | 110.4 | 717.6 | `200` (200) | — |
| `GET /api/movies?status=now_showing&limit=20` | `< 200 ms` | 50.5 | **129.9** | 140.5 | 143.8 | 337.6 | `200` (200) | **PASS** |
| `GET /api/movies/autocomplete?q=a&limit=10` | `< 200 ms` | 13.0 | **17.3** | 18.8 | 19.2 | 1534.7 | `400` (200) | **400\*** |
| `GET /api/cinemas?limit=20` | `< 200 ms` | 25.0 | **30.9** | 32.1 | 33.4 | 774.9 | `200` (200) | **PASS** |
| `GET /api/ticket-prices?limit=50` | `< 200 ms` | 32.3 | **64.1** | 70.4 | 71.3 | 520.3 | `200` (200) | **PASS** |
| `GET /api/combos?is_active=true&limit=20` | `< 200 ms` | 23.2 | **26.9** | 31.9 | 33.1 | 853.9 | `200` (200) | **PASS** |
| `GET /api/showtimes?status=on_sale&limit=20` | `< 200 ms` | 50.9 | **59.1** | 64.6 | 67.2 | 381.0 | `200` (200) | **PASS** |
| `GET /api/showtimes/1/seats` | `< 100 ms` | 25.1 | **34.7** | 39.1 | 40.6 | 737.8 | `200` (200) | **PASS** |
| `GET /api/admin/bookings?limit=20` *(auth)* | `< 200 ms` | 52.6 | **60.2** | 80.8 | 82.9 | 369.7 | `200` (200) | **PASS** |
| `GET /api/showtimes/1/attendees` *(auth)* | `< 200 ms` | 55.4 | **75.3** | 77.2 | 82.4 | 333.5 | `200` (200) | **PASS** |
| `GET /api/reports/sales?from=2026-12-01&to=2026-12-31` *(auth)* | `< 200 ms` | 48.6 | **68.7** | 88.5 | 91.6 | 387.1 | `200` (200) | **PASS** |

> `*` Ghi chú: `GET /api/movies/autocomplete?q=a&limit=10` trả `400` đúng theo quy tắc kiểm chứng của `autocompleteQuery` (`q` tối thiểu **2 ký tự** trong `services/api/src/movie-catalog/schemas.js`), đồng thời chứng minh lỗi validation được từ chối cực nhanh (p95 = **17.3 ms**, 1534.7 RPS). Đổi `q=phim` trong script rồi chạy lại nếu muốn ghi thêm số liệu `200 OK`.

### Kết quả `EXPLAIN (ANALYZE, BUFFERS)` trên toàn bộ Core API

| Truy vấn | Planning Time | Execution Time | Kế hoạch thực thi nổi bật |
| --- | --- | --- | --- |
| Danh sách phim (`status = 'now_showing'`, `LIMIT 20`) | 1.224 ms | **0.238 ms** | 1 truy vấn chính (`Seq Scan` do bảng chỉ 51 dòng seed) + batch thể loại riêng, đọc hoàn toàn từ shared buffer (`hit=9`) |
| Autocomplete phim (`ILIKE` với GIN trigram index) | 4.747 ms | **0.567 ms** | `top-N heapsort` 10 dòng; với tập 51 phim nhỏ planner chọn `Seq Scan` (0.351 ms), khi lớn sẽ dùng `movies_title_trgm_idx` |
| Danh sách suất chiếu (`status = 'on_sale'`, `LIMIT 20`) | 3.446 ms | **0.609 ms** | 1 truy vấn `JOIN` (`Hash Join` + `Nested Loop` + `Memoize` hit **37/39** lần), dùng `rooms_id_cinema_id_idx` & `cinemas_pkey` |
| Kiểm tra trùng lịch phòng chiếu (`room_id = 1`, `status <> 'cancelled'`) | 0.286 ms | **0.059 ms** | Chạy hoàn toàn trong shared buffer (`shared hit=2`), không quét đĩa |
| Sơ đồ ghế suất chiếu (`showtime_id = 1`) | 1.384 ms | **0.307 ms** | `Bitmap Index Scan` trên `showtime_seats_pkey` + `Hash Left Join seat_holds` tính `EFFECTIVE_STATUS` ngay trong SQL |
| Danh sách khán giả (`showtime_id = 1`, vé `active` + booking `confirmed`) | 2.717 ms | **0.258 ms** | `Index Scan` trên `tickets_one_active_per_seat`, `Bitmap Index Scan` trên `bookings_status_idx`, `Index Scan` trên `showtime_seats_pkey` |
| Danh sách đặt chỗ quản trị (`ORDER BY created_at DESC LIMIT 20`) | 0.414 ms | **0.293 ms** | `Hash Join` + `Nested Loop` + `Memoize` hit **117/119** lần, dùng `cinemas_pkey`, toàn bộ `shared hit=7` |
| Báo cáo doanh thu & lấp đầy (CTE `reports/sales`) | 2.890 ms | **3.280 ms** | `Index Only Scan` trên `showtime_seats_pkey` (`Heap Fetches: 0`) & `tickets_one_active_per_seat`, `Bitmap Index Scan` trên `bookings_showtime_id_idx`, `Index Scan` trên `payment_events_booking_id_idx` |

**Nhận xét:**
- **10/10 endpoint hợp lệ đều đạt mục tiêu SLA với tỉ lệ thành công 100% (200/200)**: các API danh sách & báo cáo đều có p95 từ **26.9 ms – 129.9 ms** (`< 200 ms`), đặc biệt SeatMap `/api/showtimes/1/seats` đạt p95 = **34.7 ms** (`< 100 ms`, 737.8 RPS).
- Toàn bộ 8 truy vấn lõi trên PostgreSQL đều hoàn thành nhanh: **7/8 truy vấn < 0.61 ms** và báo cáo tổng hợp phức tạp bằng CTE (`reports/sales` — 109 suất, 1.635 ghế) chỉ mất **3.280 ms** và **0 lần đọc đĩa** (`shared hit=667`).
- Kiến trúc đã **tránh triệt để N+1 query** nhờ `JOIN` một lần (`showtimes`, `seat-holds`, `attendees`, `admin-bookings`), batch `whereIn` (`movie-catalog`, `customer-bookings`) và CTE tổng hợp (`reports`).
- Với dữ liệu seed nhỏ (51 phim, 119 suất, 3 booking, 3 seat_holds), PostgreSQL tự động chọn `Seq Scan` cho các bảng 1–3 page vì nhanh hơn tra index; khi quy mô tăng lớn, các index đã tạo (`movies_title_trgm_idx`, `showtimes_*_idx`, `seat_holds_showtime_id_idx`, `showtime_seats_hold_id_idx`, `bookings_*_idx`) sẽ được planner kích hoạt để giữ độ trễ ổn định.
