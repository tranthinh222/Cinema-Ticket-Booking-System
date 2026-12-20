# UI quản lý đặt chỗ - giai đoạn 1

`/admin/bookings` sử dụng Admin Layout, navigation và metadata vai trò hiện có. Admin và manager vào được trang. Manager chỉ thấy thông báo về phạm vi cụm rạp được phân công và không có bộ lọc chọn rạp. Core API đã thực thi phạm vi này ở giai đoạn 2A. Xem [hợp đồng Admin Booking API](admin-booking-api.md).

Giao diện dùng tiếng Việt theo quy ước hiện có của client. Ngày giờ theo `Asia/Ho_Chi_Minh` và số tiền VND dùng formatter chung. Bảng có thể cuộn ngang bằng bàn phím trên màn hình hẹp.

## Các quyết định tạm thời

- DBML có `bookings.code`, `status`, `created_at`, `total_amount` và `showtime_id`. Trạng thái gồm `pending`, `confirmed`, `cancelled`, `expired`, `refunded`. Cụm rạp được suy ra từ suất chiếu, không phải trường nhập trên đặt chỗ.
- Bộ lọc chuẩn bị theo mã đặt chỗ, trạng thái và cụm rạp cho admin. Trang đầu là 1 với kích thước 20. API 2A khớp đúng mã sau khi trim và sắp xếp mới nhất trước.
- `booking-data.js` nhận nguồn dữ liệu dưới dạng `list(query, { signal })`. `code`, `status`, `cinema`, `page`, `pageSize`, DTO hiển thị `{ code, cinemaName, createdAt, status, totalAmount }`, kết quả `{ rows, totalPages }` và danh mục lọc `cinemas` là cấu trúc nội bộ của UI. API thật có thể dùng tên khác.
- Nguồn production hiện tắt. Trang hiển thị thông báo chưa kết nối, vô hiệu hóa bộ lọc và không gửi request lấy đặt chỗ. Fixture chỉ nằm trong test.
- API chi tiết 2A có suất chiếu, ghế, combo và các khoản tiền đã lưu. UI giai đoạn 1 vẫn chỉ có phần tóm tắt. Trạng thái giao dịch thuộc Payment Service.

## Khi kết nối UI ở giai đoạn 2B

1. Nối adapter với API client dùng chung theo hợp đồng 2A, truyền token từ phiên hiện có cho cả admin và manager, chuyển response về DTO của trang và giữ `AbortSignal`. Xử lý 401 theo phiên hiện tại và 403 theo quyền nghiệp vụ.
2. Nghiệm thu qua API thật bằng admin và manager ở hai rạp khác nhau. Kiểm tra kết quả lọc, trang cuối, tổng số dòng đã áp scope và chi tiết ngoài rạp.

## Kiểm tra giai đoạn 1

Chạy `npm test -w client` để kiểm tra các trạng thái và thao tác với fixture. Khi khởi động frontend với API xác thực hiện có, truy cập `/admin/bookings` bằng admin hoặc manager. Trang phải hiện trạng thái chưa kết nối mà không gửi request booking. Staff và customer phải bị từ chối truy cập.
