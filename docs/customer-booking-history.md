# Lịch sử đặt vé của khách hàng

Trang `/booking-history` nằm trong Customer Layout. Người dùng chưa đăng nhập được chuyển đến `/login` rồi quay lại trang lịch sử sau khi đăng nhập. Mục **Lịch sử đặt vé** xuất hiện trong menu tài khoản khách hàng.

## Hợp đồng API

`GET /api/bookings/mine` yêu cầu Bearer access token với vai trò `customer`. Core API lấy chủ sở hữu từ `req.user.id` và áp dụng điều kiện `bookings.user_id` cho cả dữ liệu và tổng số bản ghi. Đặt vé khách vãng lai có `user_id = NULL` tiếp tục dùng luồng tra cứu riêng.

| Query | Quy tắc |
| --- | --- |
| `page` | Số nguyên dương, mặc định `1` |
| `limit` | Số nguyên từ `1` đến `100`, mặc định `20`. Giao diện dùng `10` |

API trả `400 VALIDATION_ERROR` nếu phân trang sai hoặc query có trường ngoài hợp đồng, `401` nếu phiên không hợp lệ và `403 FORBIDDEN` nếu sai vai trò. Response có `Cache-Control: no-store`. Xem Swagger tại `/docs/`.

Response `200` có `data` và `pagination` theo quy ước dùng chung. Mỗi phần tử trong `data` gồm `code`, `status`, `created_at`, `total_amount`, `showtime` và `seats`. `showtime` cung cấp `starts_at`, `format`, `movie_title`, `cinema_name`, `room_name`. Mỗi ghế có `label` và `seat_type`. Trạng thái gồm `pending`, `confirmed`, `cancelled` và `expired`. Giá lấy từ `bookings.total_amount`, còn vị trí ghế lấy từ ảnh chụp của suất chiếu theo `booking_seats` và `showtime_seats`.

Danh sách sắp xếp theo `created_at DESC, id DESC`. Count và dữ liệu trang đọc trong cùng snapshot. Tài khoản chưa đặt vé nhận `data: []`, `total: 0`, `totalPages: 0`. Trang vượt phạm vi có `data: []` và vẫn trả tổng của tài khoản.

## Nghiệm thu trên PostgreSQL test riêng

Tạo hoặc dùng lại database cục bộ dành cho test tên `cinema_customer_bookings_test`. Cấu hình URL trong cửa sổ PowerShell hiện tại. Khi đã có biến kết nối, suite tự tạo schema fixture từ migration và seed hiện có rồi rollback.

```powershell
$pgPort = Read-Host 'Cong PostgreSQL test'
$pgUser = [Uri]::EscapeDataString((Read-Host 'Role PostgreSQL test'))
$pgSecure = Read-Host 'Mat khau PostgreSQL test' -AsSecureString
$pgPassword = [Uri]::EscapeDataString([Net.NetworkCredential]::new('', $pgSecure).Password)
$env:CUSTOMER_BOOKINGS_TEST_DATABASE_URL = "postgresql://${pgUser}:${pgPassword}@127.0.0.1:${pgPort}/cinema_customer_bookings_test"
Remove-Variable pgSecure, pgPassword
node --test services/api/test/customer-bookings.integration.test.js
Remove-Item Env:CUSTOMER_BOOKINGS_TEST_DATABASE_URL
```

Kỳ vọng `6 pass, 0 fail, 0 skip`. Suite HTTP dùng Core API và đăng nhập thật với tài khoản fixture. Vitest và Playwright a11y dùng fixture HTTP cho các trạng thái giao diện.

Để nghiệm thu trực tiếp, trỏ Core API vào một database test đã chạy migration và seed. Mở `/booking-history` và đăng nhập bằng khách hàng demo theo [Auth API](auth-api.md#demo-accounts). Với seed Core mặc định, tài khoản này thấy `DEMOBK01` và `DEMOBK03`. `DEMOBK02` thuộc luồng khách vãng lai. Kiểm tra mã, trạng thái, rạp, phòng, ghế, giờ Việt Nam và tổng tiền VND. Dùng tài khoản khách hàng chưa có đơn để kiểm tra trạng thái rỗng và tài khoản Manager để kiểm tra thông báo từ chối quyền.

Nghiệm thu lịch sử dùng các booking đã có trong Core. Khi checkout tài khoản được tích hợp, Core cần lưu `bookings.user_id` theo người dùng đăng nhập để đơn mới xuất hiện trong lịch sử. Checkout, Payment Webhook và phát hành vé cần một lượt kiểm thử riêng chạy qua các dịch vụ tương ứng.
