# API phim và thể loại

Các đường dẫn bên dưới có tiền tố `/api`. GET công khai; các thao tác ghi trên server mặc định yêu cầu access token của tài khoản admin. Khi tạo app riêng cho test, cần truyền `movieWriteAccess: { authenticate, authorize }` để đăng ký các route ghi; không truyền thì các route đó trả 404.

| Phương thức    | Đường dẫn                    | Kết quả                                           |
| -------------- | ---------------------------- | ------------------------------------------------- |
| GET            | `/movies`                    | Danh sách phim chưa xóa, có thể lọc và phân trang |
| GET            | `/movies/autocomplete?q=...` | Gợi ý tối đa 20 phim theo tên                     |
| GET            | `/movies/:slug`              | Chi tiết phim kèm thể loại                        |
| GET            | `/movies/:slug/share`        | Trang HTML chia sẻ phim với Open Graph            |
| POST           | `/movies`                    | Tạo phim và liên kết thể loại                     |
| PATCH / DELETE | `/movies/:id`                | Sửa hoặc xóa mềm phim                             |
| GET            | `/genres`                    | Danh sách thể loại                                |
| GET            | `/genres/:slug`              | Chi tiết thể loại                                 |
| POST           | `/genres`                    | Tạo thể loại                                      |
| PATCH / DELETE | `/genres/:id`                | Sửa hoặc xóa thể loại chưa được phim tham chiếu   |

`GET /movies` nhận `page` (mặc định 1), `limit` (mặc định 20, tối đa 100), `status`, `genre` (slug; lặp lại tối đa 10 lần để lấy phim thuộc tất cả thể loại đã chọn), `age_rating`, `q` (tìm trong tên), `sort` (`title`, `release_date`, `created_at`, `duration_minutes`; mặc định `release_date`) và `order` (`asc` hoặc `desc`; mặc định `desc`). Tên phim được tìm không phân biệt chữ hoa/thường. Trường sắp xếp ngoài danh sách cho phép trả 400. `GET /genres` nhận `page`, `limit`, `q` và `order` (`asc` hoặc `desc`; mặc định `asc`), tìm không phân biệt dấu và sắp xếp theo bảng chữ cái tiếng Việt trước khi phân trang. Mỗi thể loại trong danh sách có `movie_count` là số phim đang gắn với thể loại (bao gồm phim đã ẩn). Danh sách có dạng `{ data, pagination: { page, limit, total, totalPages } }`. Danh sách rỗng trả `data: []`, `total: 0`, `totalPages: 0`.

Autocomplete yêu cầu `q` dài 2–100 ký tự sau khi bỏ khoảng trắng, `limit` mặc định 10 và tối đa 20; trả `{ data: [{ id, title, slug, poster_url, status }] }`. Kết quả bắt đầu bằng `q` được ưu tiên. Cả danh sách, gợi ý và chi tiết đều bỏ qua phim đã xóa mềm.

Tạo phim yêu cầu `title`, `slug`, `duration_minutes`, `age_rating` và `genre_ids` (ít nhất một ID thể loại hợp lệ). Các trường tùy chọn: `description`, `release_date` (`YYYY-MM-DD`), `status`, `poster_url`, `trailer_url`, `director`, `cast_members`, `language`. PATCH nhận một hoặc nhiều trường đó. Tạo thể loại yêu cầu `name`, `slug`; PATCH nhận ít nhất một trường. `slug` chỉ dùng chữ thường ASCII, số và dấu gạch nối. URL ảnh/trailer phải là HTTP hoặc HTTPS. Trường ngoài hợp đồng trả 400.

Phản hồi lỗi: 400 cho dữ liệu sai, 404 cho bản ghi không tồn tại hoặc thao tác ghi chưa được đăng ký, 409 cho slug/tên trùng hoặc thể loại đang được tham chiếu. Ngày phát hành luôn là chuỗi `YYYY-MM-DD`; thời điểm tạo/cập nhật là ISO 8601.

Test tích hợp dùng transaction rồi rollback nên không lưu dữ liệu thử. Cấu hình database local đã có migration phim, sau đó chạy từ `services/api`:

```bash
node --env-file=.env --test test/movie-catalog.integration.test.js
```

`npm test -w @cinema/api` chạy toàn bộ test của API; test phim tích hợp được đánh dấu skipped nếu không có `DB_NAME` và `DB_USER`. Có thể chạy riêng bằng `npm run test:integration -w @cinema/api` sau khi migrate database.

Trang chia sẻ `GET /movies/:slug/share` trả HTML cho trình thu thập liên kết với metadata Open Graph. Dữ liệu phim được escape trước khi chèn vào HTML; chỉ ảnh HTTPS được đưa vào trang. Header CSP, Helmet và `Cache-Control: public, max-age=300` bảo vệ trang công khai; phản hồi của các thao tác ghi dùng `Cache-Control: no-store`. Đặt `CLIENT_ORIGIN` thành URL gốc của client để liên kết “Xem chi tiết phim” trỏ đúng môi trường (mặc định `http://localhost:5173`).
