# Phân quyền theo cụm rạp

Rà soát các router trên `feature/cinema-scope-authorization` theo mục 2.1 và 3.1 của đặc tả. Các đường dẫn Core bên dưới dùng tiền tố `/api` trừ khi ghi rõ. Vai trò được xét ở backend, độc lập với quyền hiển thị menu.

## Endpoint đang có

| Endpoint | Quyền hiện tại | Ownership và phạm vi |
| --- | --- | --- |
| `GET /`, `GET /api/health`, `GET /openapi.json`, `GET /docs` và asset Swagger | Công khai | Thông tin hệ thống và tài liệu. |
| `POST /auth/login` | Công khai, kiểm tra thông tin đăng nhập | Không tra cứu hồ sơ người khác. |
| `GET /auth/me` | JWT của customer, staff, manager hoặc admin | Lấy ID từ token. Service đọc hồ sơ và trạng thái tài khoản hiện tại từ DB. |
| `GET /cinemas`, `GET /cinemas/:cinemaId` | Công khai | Danh mục cụm rạp. |
| `GET /cinemas/:cinemaId/rooms`, `GET /cinemas/:cinemaId/rooms/:roomId` | Công khai | Kiểm tra phòng thuộc rạp trong URL. |
| `GET /cinemas/:cinemaId/rooms/:roomId/seats`, `GET /cinemas/:cinemaId/rooms/:roomId/seats/:seatId` | Công khai | Kiểm tra rạp, phòng và ghế theo quan hệ trong DB. Trả sơ đồ cố định của phòng. |
| `POST /cinemas`, `PATCH/DELETE /cinemas/:cinemaId` | Admin | Thiết lập tất cả rạp. |
| `POST /cinemas/:cinemaId/rooms`, `PATCH/DELETE /cinemas/:cinemaId/rooms/:roomId` | Admin | Kiểm tra rạp cha và phòng theo URL. |
| `POST/PATCH /cinemas/:cinemaId/rooms/:roomId/seats`, `PATCH/DELETE /cinemas/:cinemaId/rooms/:roomId/seats/:seatId` | Admin | Kiểm tra rạp, phòng, ghế và ID trong batch theo quan hệ thực tế. |
| `GET /ticket-prices`, `GET /ticket-prices/:id`, `GET /combos`, `GET /combos/:id` | Công khai | Bảng giá có toàn chuỗi và theo rạp. Combo dùng chung. |
| `POST /ticket-prices`, `PATCH/DELETE /ticket-prices/:id`, `POST /combos`, `PATCH/DELETE /combos/:id` | Admin | Thiết lập giá và combo toàn hệ thống. |
| `GET /movies`, `GET /movies/autocomplete`, `GET /movies/:slug`, `GET /genres`, `GET /genres/:slug` | Công khai | Danh mục dùng chung. |
| `POST /movies`, `PATCH/DELETE /movies/:id`, `POST /genres`, `PATCH/DELETE /genres/:id` | Admin | Danh mục dùng chung. Guard đã gắn trong router. Tài liệu phim/thể loại nằm riêng khỏi OpenAPI sinh tự động. |
| `GET /health` trên Payment và Notification | Công khai | Kiểm tra trạng thái dịch vụ. |
| `POST /api/notifications/emails` trên Notification | API key nội bộ | Xác thực giữa các dịch vụ. JWT người dùng không cấp quyền gửi email. |

Các route Core có bảng nghiệp vụ theo rạp hiện là GET công khai hoặc thao tác thiết lập chỉ dành cho admin. Các route ghi đã dùng `authenticate` và `authorize('admin')`. Gắn scope vào GET công khai sẽ làm đổi hợp đồng, còn gắn vào route chỉ dành cho admin sẽ không tạo thêm giới hạn. Vì vậy middleware được tích hợp trong bộ kiểm thử HTTP để sẵn sàng dùng cho các route vận hành có manager/staff.

## Dùng scopeToCinema trong router vận hành

Dùng thứ tự `authenticate → authorize(...roles) → validate → scopeToCinema → handler`. Vai trò cho phép đến từ quy tắc của route. Middleware chỉ xác định và áp phạm vi sau bước đó.

| Trường hợp | Kết quả |
| --- | --- |
| Thiếu principal đã xác thực | `401 AUTH_REQUIRED` và `WWW-Authenticate: Bearer`. JWT sai hoặc hết hạn do `authenticate` xử lý. |
| Vai trò sai hoặc manager/staff thiếu ID rạp hợp lệ | `403 FORBIDDEN`. |
| Tài nguyên không tồn tại, sai quan hệ cha–con hoặc ngoài rạp được phân công | `404 NOT_FOUND` khi dùng resolver. |
| Manager/staff hợp lệ | `res.locals.cinemaScope.cinemaId` là ID từ principal. `apply(query, column)` thêm điều kiện phạm vi. |
| Admin | `cinemaId` là `null` và `apply` giữ nguyên truy vấn. Nếu route có resolver, tài nguyên vẫn phải tồn tại và khớp quan hệ cha–con. |

- **Danh sách.** Dùng `scopeToCinema()` và áp `res.locals.cinemaScope.apply(db('rooms'), 'rooms.cinema_id')` trước khi clone truy vấn cho `COUNT`, lấy dữ liệu và phân trang. Chọn tên cột cố định từ bảng hoặc join bằng mã phía server. Gom các điều kiện OR của bộ lọc vào một nhóm AND với scope.
- **Chi tiết hoặc thao tác trên tài nguyên có ID.** Dùng resolver từ dữ liệu đã validate. Ví dụ `scopeToCinema({ resolveTarget: ({ params }) => targets.room(params.roomId, params) })`, với `targets = cinemaScopeTargets(database)`. Truyền cả `cinemaId` nếu là một phần URL. Với ghế dùng `targets.seat(params.seatId, params)`. Resolver tra `seats → rooms → cinema_id`. ID trên URL chỉ dùng để tìm bản ghi và đối chiếu quan hệ.
- **Truy vấn nghiệp vụ.** Giữ cả ID bản ghi, điều kiện cha–con và scope trong chính truy vấn đọc, sửa hoặc xóa. Với resource gián tiếp, dùng JOIN hoặc truy vấn con để scope theo cột của bản ghi cha thật. Với thay đổi ghi có nhiều bước, kiểm tra lại trong cùng transaction và khóa bản ghi cần thiết trước khi ghi. Khi tạo resource dưới phòng, lấy `cinema_id` từ phòng đã kiểm tra trong DB rồi mới ghi. Giá toàn chuỗi có `cinema_id = null` và cần chính sách riêng nếu sau này có route vận hành theo rạp.
- **Ownership cá nhân.** Route khách hàng cần ràng buộc `user_id` theo principal và trả 404 cho tài nguyên của người khác. Guest checkout cần kiểm tra quyền theo hợp đồng của booking. Hai trường hợp này nằm ngoài phạm vi của middleware rạp.

## Phần chờ tích hợp

- **Suất chiếu, Phú.** Chưa có router/migration suất chiếu trong checkout để đối chiếu route thật. Khi tích hợp, tách phần đọc công khai khỏi quản lý suất chiếu. Admin hoặc manager theo đặc tả được quản lý suất. Khi tạo, lấy rạp từ phòng. Khi đổi phòng, kiểm tra cả suất hiện tại và phòng đích. Danh sách nội bộ và chi tiết cần ràng buộc rạp qua dữ liệu gốc.
- **Đặt chỗ, giữ ghế, vé, soát vé, danh sách khán giả và báo cáo.** Checkout chưa có router Core tương ứng. Manager xem đặt chỗ và báo cáo trong rạp mình. Staff và manager xem khán giả và soát vé trong rạp mình. Cần xác nhận endpoint cụ thể với thành viên phụ trách, dùng quan hệ vé/đặt chỗ `→ showtime → room/cinema` và kiểm tra ownership cho khách. Chưa có route thanh toán hoặc webhook nghiệp vụ trong Payment để rà soát, hiện chỉ có health check.
- **Thịnh, trạng thái JWT.** Middleware đọc vai trò và phạm vi từ principal đã xác minh chữ ký. Nếu đổi rạp, hạ quyền hoặc vô hiệu hóa tài khoản, token đã phát có thể còn hiệu lực đến khi hết hạn 15 phút cộng dung sai đồng hồ 5 giây. `/auth/me` đọc DB mới nhưng không thu hồi token đã phát. Cần thống nhất cơ chế kiểm tra trạng thái trên request hoặc thu hồi phiên và phát lại token khi thay đổi phân công, cùng quy tắc cho refresh. Hoàn tất trước khi dựa vào scope cho nghiệp vụ cần thu hồi quyền ngay.

## Nghiệm thu

Chạy PowerShell tại thư mục gốc dự án. Chuẩn bị một PostgreSQL local riêng có database tên `cinema_scope_test` hoặc `cinema_scope_test_<hậu_tố>`. Test áp migration hiện có vào schema tạm và xóa schema sau khi chạy. Nhập URL database test ở prompt ẩn, theo dạng PostgreSQL URL trỏ vào loopback, không có query string.

```powershell
$scopeUrl = Read-Host 'URL PostgreSQL test rieng cho scopeToCinema' -AsSecureString
$env:CINEMA_SCOPE_TEST_DATABASE_URL = [System.Net.NetworkCredential]::new('', $scopeUrl).Password
Remove-Variable scopeUrl
try {
    node --test services/api/test/scope-to-cinema.test.js services/api/test/scope-to-cinema.integration.test.js
} finally {
    Remove-Item Env:CINEMA_SCOPE_TEST_DATABASE_URL
}
```

Mong đợi 14 test pass và 0 skip. Test HTTP dùng fixture có JWT ký trong bộ nhớ và dữ liệu hai rạp, đối chiếu cả danh sách, tổng số bản ghi, ID gián tiếp và dữ liệu sau mutation bị từ chối. Khi smoke test API thật với database dev test đã seed, kiểm tra GET rạp công khai trả 200, POST rạp thiếu bearer trả 401, bearer manager/staff trả 403. Các fixture scope không được mount trên ứng dụng chạy thật.
