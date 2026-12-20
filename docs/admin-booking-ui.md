# UI quản lý đặt chỗ — giai đoạn 2B

`/admin/bookings` dùng Admin Layout và quyền sẵn có. Admin xem toàn chuỗi và chọn cụm rạp từ danh mục rạp. Manager xem dữ liệu theo rạp được phân công. Staff và customer bị chặn tại trang quản trị. [Hợp đồng Admin Booking API](admin-booking-api.md)

## Kết nối dữ liệu

- `booking-data.js` chuyển DTO danh sách và chi tiết của hai GET thành dữ liệu hiển thị. Mã booking được trim và gửi nguyên hoa thường. API áp bộ lọc và phân trang theo `page` và `limit` với 20 dòng mỗi trang.
- Bộ lọc có hiệu lực khi bấm **Áp dụng bộ lọc** hoặc **Xóa bộ lọc**, đồng thời đưa kết quả về trang 1. Danh mục rạp có trạng thái và nút thử lại riêng, nên vẫn có thể dùng lọc mã và trạng thái khi danh mục lỗi.
- TanStack Query tách bộ nhớ đệm theo người dùng, vai trò, rạp, bộ lọc và ID chi tiết. `AbortSignal` được chuyển tới API client khi đổi truy vấn hoặc đóng hộp thoại đang tải. Phiên đăng nhập dùng cơ chế hiện có và yêu cầu đăng nhập lại khi nhận `401`.
- Chi tiết giữ nguyên giá vé, giá combo và tổng tiền đã lưu. Trạng thái và các mốc thời gian mô tả vòng đời booking. Ngày giờ dùng múi giờ Việt Nam và tiền dùng định dạng VND.

## Nghiệm thu thủ công bằng Windows PowerShell

**Cửa sổ 1**. Làm theo phần tạo database test, migration, seed và chạy Core API cổng `4301`. Tạo database mới theo mẫu `cinema_admin_bookings_test_yyyyMMdd_HHmmss` để mật khẩu seed vừa nhập được áp dụng. Dùng PostgreSQL local và mật khẩu nhập qua prompt ẩn. [Lệnh PowerShell cho Core API](admin-booking-api.md#cửa-sổ-1--tạo-database-test-chạy-test-và-core-api)

**Cửa sổ 2**. Từ thư mục gốc repo, cấu hình frontend trỏ tới Core API test rồi chạy Vite.

```powershell
Invoke-RestMethod 'http://127.0.0.1:4301/api/health'
$env:VITE_API_BASE_URL = 'http://127.0.0.1:4301/api'
npm.cmd run dev -w client -- --host 127.0.0.1 --port 5173 --strictPort
```

Mở `http://127.0.0.1:5173/admin/bookings`. Đăng nhập bằng tài khoản seed dưới đây và mật khẩu vừa đặt lúc seed. Dùng hai phiên trình duyệt riêng hoặc đăng xuất trước khi đổi vai trò.

| Bước | Kỳ vọng |
| --- | --- |
| Đăng nhập `admin@cinema.local` | Có danh sách với mã, rạp, ngày đặt, trạng thái, tổng tiền và nút **Xem chi tiết**. Có bộ lọc **Cụm rạp**. |
| Tìm ` DEMOBK01 ` rồi tìm `demobk01` | Mã đầu trả đúng một đơn sau khi trim. Mã viết thường trả trạng thái không có kết quả phù hợp. |
| Chọn trạng thái **Đã xác nhận** hoặc rạp **Sao Mai** rồi áp dụng | Chỉ các đơn thỏa đồng thời những bộ lọc đã điền được hiển thị. Đổi bộ lọc đưa kết quả về trang 1. |
| Xóa bộ lọc rồi chọn **Đã hủy** | Seed gốc trả `DEMOBK03`. Chi tiết có mốc hủy đã lưu. Bộ lọc có bốn trạng thái đặt chỗ. |
| Mở `DEMOBK01` | Hiện phim, phòng, suất chiếu, ghế A1/A2 giá `65.000 ₫` mỗi ghế, combo `65.000 ₫` và tổng `195.000 ₫`. Các mốc chưa ghi nhận có nhãn riêng. |
| Đăng nhập `manager.saomai@cinema.local` | Chỉ thấy đơn Sao Mai, không có bộ lọc rạp. Tìm mã của rạp khác trả danh sách rỗng. |
| Dùng màn hình 360 px và bàn phím | Có thể cuộn ngang trong vùng bảng. `Enter` mở chi tiết, `Esc` đóng và trả focus về nút đã mở. Khi chuyển trang, focus ở thanh phân trang. Nhấn `Tab` để đến nút phân trang còn dùng được. |
| Dừng Core API rồi áp dụng bộ lọc chưa dùng | Trang báo lỗi và có **Thử lại**. Khi Core API test chạy lại, nút tải lại dữ liệu. Để kiểm tra hết hạn, giữ phiên đến lúc hết TTL rồi xác nhận màn hình đăng nhập báo phiên đã hết hạn. |

### Dữ liệu bổ sung để thử phân trang và phạm vi rạp

Seed gốc có ba đơn ở Sao Mai. Bước tùy chọn này bổ sung 20 đơn Sao Mai và một đơn Hải Âu vào database test mới. Chạy một lần trong cửa sổ đã cấu hình các biến `DB_*` ở bước Core API, sau khi seed và trước khi khởi động API. Đoạn SQL kiểm tra tên database test trước khi ghi.

```powershell
if ($env:DB_HOST -ne '127.0.0.1' -or $env:DB_NAME -notmatch '^cinema_admin_bookings_test_[0-9]{8}_[0-9]{6}$') { throw 'Select the isolated local Admin Booking test database first' }
$fixture = @'
BEGIN;
DO $$
BEGIN
  IF current_database() !~ '^cinema_admin_bookings_test_[0-9]{8}_[0-9]{6}$' THEN
    RAISE EXCEPTION 'Use the freshly created Admin Booking test database';
  END IF;
END;
$$;
WITH original_showtime AS (
  SELECT showtime_id FROM bookings WHERE code = 'DEMOBK01'
), fixture_holds AS (
  INSERT INTO seat_holds (showtime_id, token_hash, expires_at)
  SELECT showtime_id, 'ui-smoke-' || lpad(n::text, 2, '0'), now() + interval '1 hour'
  FROM original_showtime CROSS JOIN generate_series(1, 20) AS n
  RETURNING id, showtime_id, token_hash
)
INSERT INTO bookings (code, showtime_id, hold_id, customer_name, customer_email, customer_phone, seats_amount, total_amount, created_at)
SELECT replace(token_hash, 'ui-smoke-', 'UIBOOK-'), showtime_id, id,
  'Fixture', 'booking-fixture@example.test', '000000000', 0, 0, now() - interval '1 day'
FROM fixture_holds;

WITH second_showtime AS (
  INSERT INTO showtimes (movie_id, room_id, cinema_id, format, starts_at, ends_at)
  SELECT s.movie_id, r.id, c.id, s.format, s.starts_at, s.ends_at
  FROM bookings b JOIN showtimes s ON s.id = b.showtime_id
  CROSS JOIN cinemas c JOIN rooms r ON r.cinema_id = c.id
  WHERE b.code = 'DEMOBK01' AND c.slug = 'cinema-demo-hai-au'
  ORDER BY r.id LIMIT 1
  RETURNING id
), other_hold AS (
  INSERT INTO seat_holds (showtime_id, token_hash, expires_at)
  SELECT id, 'ui-smoke-hai-au', now() + interval '1 hour' FROM second_showtime
  RETURNING id, showtime_id
)
INSERT INTO bookings (code, showtime_id, hold_id, customer_name, customer_email, customer_phone, seats_amount, total_amount)
SELECT 'UIBOOK-HAIAU', showtime_id, id, 'Fixture', 'booking-fixture@example.test', '000000000', 0, 0 FROM other_hold;
COMMIT;
'@
$fixture | & "$pgBin/psql.exe" -X -W -v ON_ERROR_STOP=1 -h $env:DB_HOST -p $env:DB_PORT -U $env:DB_USER -d $env:DB_NAME
if ($LASTEXITCODE -ne 0) { throw 'Could not load the UI fixture' }
```

Admin thấy 20 dòng ở trang 1 và 4 dòng ở trang 2. Lọc Hải Âu với các bộ lọc khác đã xóa trả `UIBOOK-HAIAU`. Manager Sao Mai thấy 20 và 3 dòng, tìm `UIBOOK-HAIAU` trả rỗng. Khi truy vấn chi tiết trả `404`, UI dùng một thông báo cho cả đơn không tồn tại và đơn ngoài phạm vi.

## Bộ kiểm thử

- `npm.cmd test -w client` kiểm tra adapter và component bằng fixture, gồm hủy request cũ, thử lại và hiển thị dữ liệu đã lưu.
- `npm.cmd run a11y -w client` chạy Playwright Chromium với fixture chặn request. Bộ này kiểm tra quyền truy cập, điều hướng bàn phím, bố cục mobile và luồng `401`/`404`.
- Các bước nghiệm thu trên dùng Core API và PostgreSQL test thật. E2E toàn stack vẫn cần một script `test:e2e` trong cấu hình dự án.
