# API cụm rạp, phòng chiếu và sơ đồ ghế

Thái Thuận phụ trách API thiết lập. Phú dùng dữ liệu phòng và ghế để gán phòng cho suất chiếu và tạo bản chụp sơ đồ khi mở bán.

| Đường dẫn | Đọc | Ghi với quyền admin |
| --- | --- | --- |
| `/api/cinemas` | `GET` danh sách cụm rạp | `POST` tạo cụm rạp |
| `/api/cinemas/{cinemaId}` | `GET` chi tiết cụm rạp | `PATCH` sửa, `DELETE` xóa |
| `/api/cinemas/{cinemaId}/rooms` | `GET` danh sách phòng | `POST` tạo phòng |
| `/api/cinemas/{cinemaId}/rooms/{roomId}` | `GET` chi tiết phòng | `PATCH` sửa, `DELETE` xóa |
| `/api/cinemas/{cinemaId}/rooms/{roomId}/seats` | `GET` danh sách ghế cố định | `POST` tạo một ghế, `PATCH` thêm hoặc sửa nhiều ghế |
| `/api/cinemas/{cinemaId}/rooms/{roomId}/seats/{seatId}` | `GET` chi tiết ghế | `PATCH` sửa, `DELETE` xóa |

- ID trong đường dẫn là số nguyên dương. Các trường ID và khóa cha do máy chủ gán. Phòng thuộc rạp khác hoặc ghế thuộc phòng khác trả `404` như tài nguyên không tồn tại.
- Danh sách trả `{ data, pagination: { page, limit, offset, total, totalPages } }`. Mặc định `page=1&limit=20`, tối đa `limit=100`. Cụm rạp và phòng sắp theo ID. Ghế sắp theo hàng, rồi theo cột. Danh sách bao gồm cả bản ghi `is_active: false`.
- Chi tiết và sửa từng bản ghi trả trực tiếp đối tượng JSON với `200`. Tạo trả đối tượng mới với `201`. Xóa trả `204` và thân phản hồi rỗng. Xóa bản ghi đang được tham chiếu trả `409`, ví dụ xóa phòng còn ghế hoặc xóa ghế đã được bản chụp suất chiếu tham chiếu. Để ngừng dùng bản ghi và giữ ID, gửi `PATCH` với `{ "is_active": false }`.

## Trường dữ liệu

- **Cụm rạp** có `id`, `name`, `slug`, `city`, `address`, `phone` (có thể là `null`), `is_active`, `created_at`, `updated_at`. Khi tạo, gửi `name`, `slug`, `city`, `address`. Slug dùng chữ thường ASCII, số và dấu gạch nối giữa các nhóm ký tự.
- **Phòng** có `id`, `cinema_id`, `name`, `screen_type` (`standard` hoặc `imax`, mặc định `standard`), `supports_3d` (mặc định `false`), `total_rows`, `total_columns`, `is_active`, `created_at`, `updated_at`. Khi tạo, gửi `name`, `total_rows`, `total_columns`. Tên phòng duy nhất trong mỗi rạp.
- **Ghế** có `id`, `room_id`, `row_label`, `column_number`, `seat_type`, `span`, `is_active`. Khi tạo, gửi `row_label`, `column_number`. Hàng mới dùng `A` đến `Z`, rồi `AA`, `AB`… tương ứng hàng 1, 26, 27, 28. Cột bắt đầu từ 1. Ghế `standard` và `vip` chiếm một ô. Ghế `couple` chiếm hai cột kề nhau và được lưu thành một bản ghi với một ID. Mặc định `seat_type=standard`. Nếu bỏ qua `span`, máy chủ suy ra theo loại ghế.
- `is_active` mặc định là `true` khi tạo. Ghế ngừng sử dụng vẫn chiếm vị trí trong sơ đồ. Phòng chỉ được thu nhỏ nếu mọi ghế vẫn nằm trong lưới mới.

## Sửa nhiều ghế

Gửi `PATCH` vào danh sách ghế với body dạng dưới đây. Các phần tử có `id` sửa ghế của phòng hiện tại. Phần tử không có `id` tạo ghế mới. Các ghế không xuất hiện trong body được giữ nguyên.

```json
{
  "seats": [
    { "id": 12, "column_number": 3 },
    { "row_label": "B", "column_number": 4, "seat_type": "couple" }
  ]
}
```

Phản hồi `200` có dạng `{ data: [...] }` theo thứ tự yêu cầu. Transaction kiểm tra sơ đồ sau khi áp dụng toàn bộ thay đổi, cho phép đổi chỗ mà vẫn giữ ID và hoàn tác toàn bộ khi một thao tác thất bại. Phòng được khóa trong lúc sửa sơ đồ hoặc đổi kích thước.

| Mã | Trường hợp |
| --- | --- |
| `400` | JSON hỏng, body hoặc query sai kiểu, ID lặp trong một batch |
| `404` | Tài nguyên không tồn tại hoặc sai quan hệ cha–con |
| `409` | Trùng slug, tên phòng, ghế chồng lấn hoặc bản ghi đang được tham chiếu |
| `422` | Ghế vượt lưới, span sai theo loại hoặc thu nhỏ phòng làm ghế vượt lưới |

Lỗi có trường `error`. Lỗi JSON và Zod có thêm `code` theo error handler chung. Zod trả thêm `details` với nguồn và mã lỗi.

## Tích hợp với suất chiếu và quyền quản trị

- Dùng cặp `room_id` và `cinema_id` từ chi tiết phòng. Kiểm tra `is_active`, `screen_type` và `supports_3d` khi chọn phòng và định dạng suất.
- Khi mở bán, lấy các ghế có `is_active: true` của phòng và sao chép `id` sang `seat_id`, cùng `room_id`, `row_label`, `column_number`, `seat_type`, `span` vào `showtime_seats`. Trong cùng service, có thể khóa dòng phòng và đọc sơ đồ bằng Knex trong transaction mở bán để có một bản chụp nhất quán. Các yêu cầu `GET` phân trang phù hợp để hiển thị sơ đồ.
- App mặc định mở sáu GET công khai và mười thao tác ghi cho admin. Gửi access token từ `POST /api/auth/login` trong header `Authorization: Bearer <token>`. Thiếu token hoặc token hết hạn trả 401, sai vai trò trả 403. Swagger công bố các thao tác ghi với bearerAuth.
- Các router vận hành có quyền manager hoặc staff dùng hướng dẫn [giới hạn theo cụm rạp](cinema-scope-authorization.md).

## Kiểm thử local

Tạo database PostgreSQL local riêng tên `cinema_api_test` hoặc có hậu tố như `cinema_api_test_week2`. Đặt `CINEMA_API_TEST_DATABASE_URL` đến database đó, sau đó chạy `node --test services/api/test/cinema-api.integration.test.js` từ thư mục gốc. Test áp dụng migration vào schema riêng và xóa schema sau khi chạy. Để chạy cả bộ kiểm thử migration tuần 1, đặt thêm `CINEMA_SETUP_TEST_DATABASE_URL` trỏ đến database local riêng có tên bắt đầu bằng `cinema_setup_test`, rồi chạy `npm run test -w @cinema/api`.
