# API bảng giá vé và combo

Module cung cấp dữ liệu danh mục cho quản trị và cho luồng đặt vé của Hòa. Giá là số nguyên VND từ 0 đến 2.147.483.647. Mỗi bản ghi có `id`, `created_at`, `updated_at`. Ngày giờ trả về theo ISO 8601.

| Tài nguyên | Đọc | Ghi khi tích hợp quyền admin |
| --- | --- | --- |
| `/api/ticket-prices`, `/api/combos` | GET danh sách | POST tạo, trả bản ghi với 201 |
| `/api/ticket-prices/{id}`, `/api/combos/{id}` | GET chi tiết | PATCH sửa, trả bản ghi với 200. DELETE xóa, trả 204 |

Danh sách sắp theo `id` tăng dần, trả `{ data, pagination: { page, limit, offset, total, totalPages } }`. Mặc định trang 1, 20 dòng, tối đa 100 dòng/trang. Tổng số bản ghi được tính sau khi lọc. GET chi tiết trả trực tiếp đối tượng.

## Bảng giá vé

| Trường | Giá trị khi tạo |
| --- | --- |
| `cinema_id` | ID rạp hoặc `null`. Bỏ qua để tạo giá toàn chuỗi. |
| `format` | `2D`, `3D`, `IMAX` |
| `seat_type` | `standard`, `vip`, `couple` |
| `day_type` | `weekday`, `weekend`, `holiday` |
| `price` | Số nguyên VND |

Bốn chiều phạm vi, định dạng, loại ghế và loại ngày xác định duy nhất một mức giá. Danh sách mặc định gồm mọi phạm vi. Lọc bằng `cinema_id=global` để lấy giá toàn chuỗi, hoặc `cinema_id=<id>` để lấy riêng các giá của rạp đó. Có thể kết hợp với `format`, `seat_type`, `day_type`. Bộ lọc theo ID rạp trả danh sách rỗng khi rạp chưa có mức giá riêng. Phần booking quyết định chọn mức giá áp dụng và thời điểm chốt giá.

Ví dụ với seed hiện tại, `GET /api/ticket-prices?cinema_id=global&format=2D&seat_type=standard&day_type=weekday` trả một mức giá 65.000 đồng. Thay `global` bằng ID của Rạp mẫu Sao Mai để lấy mức riêng 60.000 đồng.

## Combo bắp nước

| Trường | Giá trị khi tạo |
| --- | --- |
| `name` | Tên bắt buộc, có nội dung sau khi bỏ khoảng trắng hai đầu |
| `price` | Số nguyên VND |
| `description`, `image_url` | Tùy chọn, có thể gửi `null` để xóa nội dung. Ảnh dùng URL HTTP hoặc HTTPS. |
| `is_active` | Boolean, mặc định `true` |

Danh sách quản trị gồm cả combo ngừng bán. Dùng `GET /api/combos?is_active=true` cho danh sách đang bán. Gửi `PATCH` với `{"is_active":false}` để ngừng bán và giữ ID.

## Ghi dữ liệu và phân quyền

PATCH cần ít nhất một trường hợp lệ. Các trường ngoài hợp đồng, kể cả ID và timestamp trong body, trả 400. ID sai định dạng, giá sai kiểu, bộ lọc hoặc phân trang không hợp lệ cũng trả 400. ID hợp lệ nhưng thiếu bản ghi trả 404. Xung đột khóa duy nhất hoặc khóa ngoại trả 409. Phản hồi lỗi có trường `error`. Lỗi validation có thêm `code` và `details`.

App hiện chỉ mount bốn GET. Sáu route ghi trả 404 và không xuất hiện tại `/openapi.json`. Khi có auth, truyền `catalogWriteAccess: { authenticate, authorize }` vào `createApp`, với `authorize` đã cấu hình cho admin. Router dùng cùng danh sách thao tác cho Express và OpenAPI.

Hai trang `/admin/ticket-prices` và `/admin/combos` dùng API client chung. Khi tích hợp phiên đăng nhập, trang có thể nhận prop `adminRequest(path, options)` bọc API client với thông tin xác thực của phiên admin. Đến lúc đó, trang mới cho mở biểu mẫu và gửi thao tác ghi. Backend kiểm tra quyền cho từng yêu cầu.

## Nghiệm thu local

Trong thư mục gốc repo, dùng PowerShell và database test đã có seed. Các lệnh dưới đây dùng cổng PostgreSQL 55487 và tên database của phiên nghiệm thu tuần 2. Nếu cài PostgreSQL ở cổng khác, thay giá trị DB_PORT bằng cổng của database test.

```powershell
$env:NODE_ENV = 'development'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55487'
$env:DB_NAME = 'cinema_api_test_week2'
$env:DB_USER = Read-Host 'Tai khoan PostgreSQL test'
$pgSecret = Read-Host 'Mat khau PostgreSQL test' -AsSecureString
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new('', $pgSecret).Password
Remove-Variable pgSecret
$env:PORT = '3000'
npm.cmd run start -w @cinema/api
```

Mở PowerShell thứ hai tại cùng thư mục.

```powershell
$env:VITE_API_BASE_URL = '/api'
npm.cmd run dev -w client -- --host 127.0.0.1 --port 5173 --strictPort
```

1. Mở [Swagger UI](http://127.0.0.1:3000/docs/), tìm Ticket prices và Combos. Chạy GET danh sách với `limit=1`, rồi GET chi tiết bằng ID vừa nhận.
2. Mở [Bảng giá vé](http://127.0.0.1:5173/admin/ticket-prices). Với seed gốc có 28 mức giá. So sánh cùng định dạng 2D, ghế thường, ngày thường giữa Toàn chuỗi và Rạp mẫu Sao Mai.
3. Mở [Combo bắp nước](http://127.0.0.1:5173/admin/combos). Kiểm tra hai combo giá 65.000 và 99.000 đồng. Lọc Ngừng bán sẽ thấy trạng thái trống trên seed gốc.
4. Trên cả hai trang, kiểm tra thông báo chỉ đọc và các nút Thêm, Sửa, Xóa bị khóa. Trong PowerShell thứ ba, chạy hai lệnh sau. Mỗi lệnh phải trả HTTP 404.

```powershell
curl.exe -i -X POST http://127.0.0.1:3000/api/ticket-prices
curl.exe -i -X POST http://127.0.0.1:3000/api/combos
```

Bộ test PostgreSQL danh mục dùng `CINEMA_CATALOG_TEST_DATABASE_URL` trỏ tới database loopback tên `cinema_catalog_test` hoặc `cinema_api_test`, có thể có hậu tố như `_week2`. Test dùng schema riêng và rollback. Các bộ test cũ tiếp tục dùng `CINEMA_API_TEST_DATABASE_URL` và `CINEMA_SETUP_TEST_DATABASE_URL`. Nếu dùng chung database test API với bài test danh mục, chạy tuần tự bằng `node --test --test-concurrency=1 services/api/test/*.test.js` từ thư mục gốc.
