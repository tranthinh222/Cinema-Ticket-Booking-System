# Báo cáo thiết kế API, Bảo mật DoS và Hiệu năng

Tài liệu này tổng hợp các quy ước thiết kế API, trích đoạn OpenAPI 3.1, cấu hình Knex/logging, kiểm thử DoS/rate-limit và hướng dẫn chạy `EXPLAIN ANALYZE` / benchmark cho các module: **Suất chiếu (`showtimes`)**, **Giữ ghế & SeatMap (`seat-holds`)**, **Soát vé (`check-in`)**, và **Danh sách khán giả (`showtimes/:id/attendees`)**.

---

## 1. Quy ước thiết kế API & hạ tầng `services/api`

- **Stack**: Express 5, Knex + PostgreSQL 17, Zod v4, JWT (`jose`), `pino` + `pino-http`, OpenAPI 3.1 (`@asteasolutions/zod-to-openapi`).
- **Logging có cấu trúc (`pino-http`)**:
  - Tự sinh hoặc truyền tiếp header `x-request-id` (đồng bộ với `services/payment`).
  - Tự ẩn header nhạy cảm: `req.headers.authorization`, `req.headers["x-hold-token"]`.
  - Mức log điều khiển bằng `LOG_LEVEL` (mặc định `info`; tự chuyển `silent` khi `NODE_ENV=test`).
- **Cấu hình Knex (`services/api/knexfile.js`)**:
  - Connection pool: `development` (0–10), `test` (0–5), `production` (2–20).
  - Bảo vệ chống truy vấn treo: `pool.afterCreate` thiết lập `SET statement_timeout = 5000` (5 giây, ghi đè qua `DB_STATEMENT_TIMEOUT_MS`).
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

Tài liệu đầy đủ được sinh tự động tại `GET /openapi.json` và hiển thị bằng Swagger UI tại `GET /docs/`. Dưới đây là trích đoạn các endpoint chính thuộc phạm vi của Phú:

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

## 3. Phòng chống Denial of Service (DoS) & Rate Limit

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

> Giới hạn của thiết kế in-memory: phù hợp cho 1 instance (Render free tier). Khi mở rộng nhiều replica cần chuyển bộ đếm sang Redis dùng chung.

---

## 4. Chỉ mục PostgreSQL & tránh N+1

Migration `20261225000000_add_showtime_indexes.js` bổ sung 6 chỉ mục cho các truy vấn nóng:

1. `showtimes_room_id_starts_at_idx (room_id, starts_at) WHERE status <> 'cancelled'` — kiểm tra trùng phòng khi tạo/sửa suất chiếu.
2. `showtimes_status_starts_at_idx (status, starts_at)` — lịch chiếu công khai (`status = 'on_sale'`, sắp xếp `starts_at`).
3. `showtimes_movie_id_starts_at_idx (movie_id, starts_at)` — lọc lịch chiếu theo phim.
4. `showtimes_cinema_id_starts_at_idx (cinema_id, starts_at)` — lọc lịch chiếu theo cụm rạp.
5. `seat_holds_showtime_id_idx (showtime_id)` — tra cứu và dọn dữ liệu giữ ghế theo suất.
6. `showtime_seats_hold_id_idx (hold_id) WHERE hold_id IS NOT NULL` — nhả ghế khi `DELETE /api/holds/:id`.

**Tránh N+1**:
- `listShowtimes()` và `getShowtime()` dùng 1 câu `JOIN` lấy luôn `movies`, `rooms`, `cinemas`.
- `listShowtimeSeats()` dùng 1 câu `LEFT JOIN seat_holds` tính `EFFECTIVE_STATUS` ngay trong SQL.
- `listAttendees()` dùng 1 câu `JOIN` (`tickets`, `bookings`, `showtime_seats`, `LEFT JOIN users`).

---

## 5. Cách chạy Benchmark & `EXPLAIN ANALYZE` cho báo cáo

```powershell
# 1. Tắt rate limit khi đo throughput thô (chạy trên instance API local)
$env:RATE_LIMIT_DISABLED="true"
npm run dev -w @cinema/api

# 2. Chạy benchmark HTTP + EXPLAIN ANALYZE
cd d:\Cinema-Ticket-Booking-System\services\api
node scripts/benchmark-showtimes.mjs `
  --base http://localhost:3000 `
  --showtime 1 `
  --concurrency 20 `
  --requests 200 `
  --db "postgres://postgres:postgres@localhost:5432/cinema_api"
```

### Kết quả đo thực tế (200 requests, 20 kết nối đồng thời, `RATE_LIMIT_DISABLED=true`)

| Endpoint | Mục tiêu p95 | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | RPS | Status | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET /api/health` | *(tham chiếu)* | 13.6 | 49.0 | 59.3 | 111.7 | 779.7 | `200` (200/200) | — |
| `GET /api/showtimes?status=on_sale&limit=20` | `< 200 ms` | 60.6 | **146.8** | 160.4 | 163.9 | 293.1 | `200` (200/200) | **PASS** |
| `GET /api/showtimes/1/seats` | `< 100 ms` | 29.3 | **41.7** | 44.5 | 45.9 | 679.1 | `200` (200/200) | **PASS** |

### Kết quả `EXPLAIN (ANALYZE, BUFFERS)` trên PostgreSQL

| Truy vấn | Planning Time | Execution Time | Kế hoạch thực thi nổi bật |
| --- | --- | --- | --- |
| Danh sách suất chiếu (`status = 'on_sale'`, `LIMIT 20`) | 3.714 ms | **0.822 ms** | 1 truy vấn `JOIN` (`Hash Join` + `Nested Loop` + `Memoize` hit 37/39 lần), dùng `rooms_id_cinema_id_idx` và `cinemas_pkey` — không bị N+1 |
| Kiểm tra trùng lịch phòng chiếu (`room_id = 1`, `status <> 'cancelled'`) | 0.214 ms | **0.052 ms** | Chạy hoàn toàn trong shared buffer (`shared hit=2`), lọc xong ngay trong 0.052 ms |
| Sơ đồ ghế suất chiếu (`showtime_id = 1`) | 1.697 ms | **0.282 ms** | `Bitmap Index Scan` trên `showtime_seats_pkey` + `Hash Left Join seat_holds` tính `EFFECTIVE_STATUS` ngay trong SQL |
| Danh sách khán giả (`showtime_id = 1`, vé `active` + booking `confirmed`) | 5.085 ms | **0.871 ms** | `Index Scan` trên `tickets_one_active_per_seat`, `Bitmap Index Scan` trên `bookings_status_idx`, `Index Scan` trên `showtime_seats_pkey` |

**Nhận xét cho báo cáo:**
- Cả hai endpoint trọng tâm đều **đạt mục tiêu độ trễ** dưới tải 20 request đồng thời: danh sách suất chiếu p95 = **146.8 ms** (`< 200 ms`), sơ đồ ghế p95 = **41.7 ms** (`< 100 ms`), tỉ lệ thành công **100% (200/200)**.
- Với tập dữ liệu seed nhỏ (~119 dòng `showtimes`, 3 dòng `seat_holds`), trình tối ưu của PostgreSQL chủ động chọn `Seq Scan` cho `showtimes` và `seat_holds` vì toàn bộ bảng chỉ chiếm 1–2 page trong bộ nhớ (nhanh hơn đọc index — thực tế chỉ mất **0.052 ms** và **0.282 ms**); khi dữ liệu tăng lớn (hàng chục nghìn suất/phiên giữ ghế), các index `showtimes_status_starts_at_idx`, `showtimes_room_id_starts_at_idx`, `seat_holds_showtime_id_idx` và `showtime_seats_hold_id_idx` sẽ được planner tự động sử dụng để giữ độ trễ ổn định.
- Mọi truy vấn đọc đều hoàn thành trong **< 1 ms** ở tầng CSDL và **không có mẫu N+1 query**.
- Chênh lệch giữa `Execution Time` ở DB (`0.822 ms`) và p95 HTTP (`146.8 ms`) ở `/api/showtimes` chủ yếu do `syncLifecycleStatuses()` chạy cập nhật trạng thái trước khi đọc và chi phí xử lý đồng thời 20 request trên 1 tiến trình Node.js + kết nối local; khi dữ liệu lớn hơn có thể chuyển bước đồng bộ vòng đời sang tác vụ định kỳ riêng nếu cần tăng thêm RPS.
