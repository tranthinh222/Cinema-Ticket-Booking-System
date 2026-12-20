# Admin Booking API — giai đoạn 2A

Hai endpoint đọc được mount trong Core API. Mở `/docs/` và tìm nhóm **Admin bookings**, hoặc xem `/openapi.json`. Cả hai endpoint yêu cầu `Authorization: Bearer <access_token>` và trả `Cache-Control: no-store`.

## Quyền truy cập

| Vai trò | `GET /api/admin/bookings` | `GET /api/admin/bookings/{id}` |
| --- | --- | --- |
| Admin | Tất cả rạp, có thể lọc theo `cinema_id` | Mọi booking |
| Manager có rạp được phân công | Chỉ booking và số đếm của rạp được phân công. Gửi `cinema_id` hợp lệ trả `403`. | Chỉ booking của rạp được phân công. Booking ngoài rạp trả `404`. |
| Manager thiếu rạp được phân công | `403` | `403` |
| Staff, customer | `403` | `403` |
| Thiếu JWT hoặc JWT không hợp lệ/hết hạn | `401` | `401` |

Chuỗi middleware là `authenticate → authorize('admin', 'manager') → validate → scopeToCinema`. Query áp phạm vi theo `bookings.showtime_id → showtimes.cinema_id` cho cả danh sách, số đếm và truy vấn chi tiết. Phạm vi manager dùng phân công trong JWT theo hợp đồng hiện hành. Cấp lại phiên sau khi đổi phân công để token phản ánh dữ liệu mới.

## Danh sách

| Tham số | Cách xử lý |
| --- | --- |
| `code` | Bỏ khoảng trắng hai đầu, khớp đúng toàn bộ mã và phân biệt hoa thường. Mã rỗng sau khi trim trả `400`. |
| `status` | `pending`, `confirmed`, `cancelled`, `expired` hoặc `refunded`. |
| `cinema_id` | Số nguyên dương trong phạm vi PostgreSQL `integer`. Dành cho admin. |
| `page` | Số nguyên dương, mặc định `1`. |
| `limit` | Số nguyên `1`–`100`, mặc định `20`. |

Các bộ lọc được kết hợp bằng AND. API trả `400 VALIDATION_ERROR` khi tham số không hợp lệ, bị lặp, không được hỗ trợ hoặc tạo offset ngoài phạm vi số nguyên an toàn. Thứ tự cố định là `created_at DESC, id DESC`. Trang rỗng trả `200` với `data: []` và metadata phản ánh số bản ghi sau khi đã áp quyền và bộ lọc.

- `data[]` gồm `id`, `code`, `status`, `created_at`, `total_amount` và `cinema: { id, name }`.
- `pagination` gồm `page`, `limit`, `offset`, `total` và `totalPages`. `totalPages` là `0` khi `total` là `0`. Trong mỗi phản hồi, danh sách và số đếm dùng cùng một snapshot PostgreSQL.

## Chi tiết

`id` là số nguyên dương trong phạm vi PostgreSQL `integer`. Response `200` là một object với toàn bộ trường của phần tử danh sách và các trường sau.

| Trường | Giá trị |
| --- | --- |
| `showtime` | `{ id, starts_at, format, movie_title, room_name }` |
| `seats_amount`, `combos_amount` | Các khoản tiền lưu trên booking |
| `seats[]` | `{ row_label, column_number, span, seat_type, unit_price }` |
| `combos[]` | `{ name, quantity, unit_price }` |
| `confirmed_at`, `cancelled_at`, `refunded_at` | Mốc vòng đời booking, có thể là `null` |

Thời gian là ISO 8601 UTC, tiền là số nguyên VND. `bookings` cung cấp tổng tiền và trạng thái. Vị trí ghế lấy từ `showtime_seats` theo cặp `(showtime_id, seat_id)`, giá ghế lấy từ `booking_seats.price`, giá combo lấy từ `booking_combos.unit_price`. Tên phim, phòng, rạp và combo lấy từ các bản ghi liên quan trong Core. Booking ngoài phạm vi và booking không tồn tại có cùng response `404 NOT_FOUND`.

`status` thể hiện vòng đời **booking**. Trạng thái giao dịch thuộc Payment Service. Các endpoint đọc này chỉ dùng Core PostgreSQL. DTO loại trừ thông tin liên hệ, mã QR, token giữ ghế, ID giao dịch, sự kiện thanh toán và payload webhook. API đọc giá đã lưu, vì vậy không phụ thuộc logic tính giá của PR #21.

## Nghiệm thu trên Windows PowerShell

Chạy từ thư mục gốc của repo có dependencies đã cài. Ví dụ dưới đây dùng PostgreSQL local cổng `55487` và tạo database riêng để chạy migration, seed và test. Dán từng lệnh vào PowerShell. Các prompt mật khẩu không hiện nội dung.

### Cửa sổ 1 — tạo database test, chạy test và Core API

```powershell
$pgBin = 'C:/Program Files/PostgreSQL/17/bin'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55487'
$env:DB_USER = 'postgres'
& "$pgBin/pg_isready.exe" -h $env:DB_HOST -p $env:DB_PORT
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL test is unavailable' }
$env:DB_NAME = 'cinema_admin_bookings_test_' + (Get-Date -Format 'yyyyMMdd_HHmmss')
& "$pgBin/createdb.exe" -W -h $env:DB_HOST -p $env:DB_PORT -U $env:DB_USER $env:DB_NAME
if ($LASTEXITCODE -ne 0) { throw 'Could not create the isolated test database' }
$env:DB_PASSWORD = [Net.NetworkCredential]::new('', (Read-Host 'Mat khau PostgreSQL' -AsSecureString)).Password
$encodedPg = [uri]::EscapeDataString($env:DB_PASSWORD)
$env:ADMIN_BOOKINGS_TEST_DATABASE_URL = "postgresql://${env:DB_USER}:${encodedPg}@${env:DB_HOST}:${env:DB_PORT}/${env:DB_NAME}"
Remove-Variable encodedPg
node --test services/api/test/admin-bookings.integration.test.js
if ($LASTEXITCODE -ne 0) { throw 'Admin booking integration test failed' }
Remove-Item Env:ADMIN_BOOKINGS_TEST_DATABASE_URL
$env:NODE_ENV = 'test'
$env:PORT = '4301'
$env:JWT_ACCESS_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:NOTIFICATION_API_KEY = [guid]::NewGuid().ToString('N')
$env:SEED_USER_PASSWORD = [Net.NetworkCredential]::new('', (Read-Host 'Mat khau moi cho tai khoan seed test' -AsSecureString)).Password
if ([string]::IsNullOrWhiteSpace($env:SEED_USER_PASSWORD)) { throw 'Enter a test account password' }
npm.cmd run migrate:latest -w @cinema/api
if ($LASTEXITCODE -ne 0) { throw 'Migration failed' }
npm.cmd run seed:run -w @cinema/api
if ($LASTEXITCODE -ne 0) { throw 'Seed failed' }
Remove-Item Env:SEED_USER_PASSWORD
npm.cmd run start -w @cinema/api
```

Kỳ vọng `pg_isready` báo `accepting connections`, test báo `pass 8`, `fail 0`, `skipped 0` và API chạy cổng `4301`. Bộ integration test tự chuẩn bị và dọn schema tạm, gồm ca cập nhật đồng thời giữa hai kết nối. Migration và seed sau đó chuẩn bị dữ liệu cho phần gọi API thủ công.

### Cửa sổ 2 — kiểm tra HTTP

```powershell
$base = 'http://127.0.0.1:4301'
$bookings = "$base/api/admin/bookings"
Invoke-RestMethod "$base/api/health"
Start-Process "$base/docs/"
$spec = Invoke-RestMethod "$base/openapi.json"
$spec.paths.'/api/admin/bookings'.get.security
$spec.paths.'/api/admin/bookings/{id}'.get.security
$seedPassword = [Net.NetworkCredential]::new('', (Read-Host 'Nhap lai mat khau tai khoan seed test' -AsSecureString)).Password

function Get-BookingHeaders($email) {
  $body = @{ email = $email; password = $seedPassword } | ConvertTo-Json -Compress
  $session = Invoke-RestMethod "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body $body
  @{ Authorization = 'Bearer ' + $session.access_token }
}

$adminHeaders = Get-BookingHeaders 'admin@cinema.local'
$managerHeaders = Get-BookingHeaders 'manager.saomai@cinema.local'
$staffHeaders = Get-BookingHeaders 'staff.saomai@cinema.local'
$customerHeaders = Get-BookingHeaders 'customer@cinema.local'
Remove-Variable seedPassword
$page = Invoke-RestMethod "${bookings}?page=1&limit=1" -Headers $adminHeaders
$page.pagination
$match = Invoke-RestMethod "${bookings}?code=DEMOBK01&status=confirmed" -Headers $adminHeaders
$match.data
$id = $match.data[0].id
$cinemaId = $match.data[0].cinema.id
Invoke-RestMethod "$bookings/$id" -Headers $adminHeaders | ConvertTo-Json -Depth 6
(Invoke-RestMethod "${bookings}?cinema_id=$cinemaId" -Headers $adminHeaders).pagination
(Invoke-RestMethod "${bookings}?code=demobk01" -Headers $adminHeaders).pagination
(Invoke-RestMethod $bookings -Headers $managerHeaders).pagination
```

Kỳ vọng health trả `ok`, hai GET trong Swagger có `bearerAuth`, trang đầu trả một dòng và tổng đếm lớn hơn một. `DEMOBK01` trả đơn `confirmed` với ghế mẫu A1/A2 và combo đã lưu. `demobk01` trả danh sách rỗng. Kết quả manager chỉ gồm booking ở rạp Sao Mai. Seed gốc đặt các booking mẫu ở Sao Mai. Bộ integration test tạo thêm đơn ở rạp thứ hai để xác nhận `404` ngoài rạp và `total` sau khi áp scope.

```powershell
function Get-BookingStatus($url, $headers = @{}) {
  try {
    (Invoke-WebRequest $url -UseBasicParsing -Headers $headers -ErrorAction Stop).StatusCode
  } catch {
    if ($null -eq $_.Exception.Response) { throw }
    [int]$_.Exception.Response.StatusCode
  }
}

Get-BookingStatus $bookings
Get-BookingStatus $bookings $staffHeaders
Get-BookingStatus "$bookings/$id" $customerHeaders
Get-BookingStatus "${bookings}?cinema_id=$cinemaId" $managerHeaders
Get-BookingStatus "${bookings}?limit=101" $adminHeaders
Get-BookingStatus "$bookings/2147483647" $adminHeaders
Remove-Variable adminHeaders, managerHeaders, staffHeaders, customerHeaders
```

Kỳ vọng các mã theo thứ tự là `401`, `403`, `403`, `403`, `400`, `404`. Dùng `Ctrl+C` trong cửa sổ 1 để dừng API rồi đóng hai cửa sổ để xóa các biến theo phiên.

Trang `/admin/bookings` dùng hai endpoint này từ giai đoạn 2B. Xem [hướng dẫn nghiệm thu Admin Booking UI](admin-booking-ui.md).
