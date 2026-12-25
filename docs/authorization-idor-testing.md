# Kiểm thử phân quyền và IDOR - tuần 3, giai đoạn 1

Đối chiếu đặc tả mục 2.1 và 3.1, schema DBML và router Core được đăng ký tại `services/api/src/app.js`. Bảng dưới mô tả quyền đã có trước kiểm thử và kỳ vọng sau kiểm thử. Các quyền sản phẩm giữ nguyên. API mua vé, vận hành suất chiếu và soát vé đang chờ tích hợp.

## Ma trận endpoint Core

`:c` là ID rạp, `:r` là ID phòng, `:s` là ID ghế. Admin, manager và staff trong bảng là người dùng đã xác thực.

| Endpoint | Phân loại | Quyền và phạm vi |
| --- | --- | --- |
| `GET /`, `GET /api/health`, `GET /openapi.json`, `GET /docs` và tài nguyên Swagger dưới `/docs/` | Public | Tất cả. |
| `POST /api/auth/login` | Public | Tất cả có thể gửi thông tin đăng nhập. Tài khoản hợp lệ nhận JWT. |
| `GET /api/auth/me` | Authenticated, ownership theo principal | Customer, staff, manager, admin xem chính hồ sơ của mình. Backend lấy subject từ JWT, kiểm tra tài khoản trong DB. |
| `GET /api/cinemas`, `GET /api/cinemas/:c` | Public | Tất cả. |
| `GET /api/cinemas/:c/rooms`, `GET /api/cinemas/:c/rooms/:r` | Public | Tất cả. Danh sách và số đếm theo rạp trên URL. Phòng sai rạp trả 404. |
| `GET /api/cinemas/:c/rooms/:r/seats`, `GET /api/cinemas/:c/rooms/:r/seats/:s` | Public | Tất cả. Phòng sai rạp hoặc ghế sai phòng trả 404. |
| `POST /api/cinemas`, `PATCH/DELETE /api/cinemas/:c` | Role-protected | Admin. |
| `POST /api/cinemas/:c/rooms`, `PATCH/DELETE /api/cinemas/:c/rooms/:r` | Role-protected | Admin. Phải khớp rạp cha thực tế. |
| `POST/PATCH /api/cinemas/:c/rooms/:r/seats`, `PATCH/DELETE /api/cinemas/:c/rooms/:r/seats/:s` | Role-protected | Admin. Kiểm tra rạp, phòng và ghế, kể cả ID trong batch. |
| `GET /api/ticket-prices`, `GET /api/ticket-prices/:id`, `GET /api/combos`, `GET /api/combos/:id` | Public | Tất cả. `cinema_id` trên danh mục giá công khai là bộ lọc dữ liệu. |
| `POST /api/ticket-prices`, `PATCH/DELETE /api/ticket-prices/:id`, `POST /api/combos`, `PATCH/DELETE /api/combos/:id` | Role-protected | Admin. Giá có thể áp dụng theo rạp hoặc toàn chuỗi. Combo dùng chung. |
| `GET /api/movies`, `GET /api/movies/autocomplete`, `GET /api/movies/:slug`, `GET /api/genres`, `GET /api/genres/:slug` | Public | Tất cả. Phim và thể loại có tài liệu riêng, ngoài OpenAPI Core hiện sinh. |
| `POST /api/movies`, `PATCH/DELETE /api/movies/:id`, `POST /api/genres`, `PATCH/DELETE /api/genres/:id` | Role-protected | Admin. |
| Router vận hành theo rạp | Cinema-scoped, Pending Integration | Checkout này chưa mount router nghiệp vụ dùng `scopeToCinema`. Quan hệ cha–con ở router thiết lập vẫn được kiểm tra độc lập với phạm vi của principal. |

### Kỳ vọng theo đối tượng

| Đối tượng | GET công khai | `GET /api/auth/me` | 22 thao tác ghi của admin |
| --- | --- | --- | --- |
| Anonymous | 200 cho tài nguyên hợp lệ | 401 | 401 |
| Customer | 200 | 200, hồ sơ chính mình | 403 |
| Staff rạp A hoặc B | 200, kể cả danh mục công khai ngoài rạp được giao | 200, hồ sơ chính mình | 403 ở cả hai rạp |
| Manager rạp A hoặc B | 200, kể cả danh mục công khai ngoài rạp được giao | 200, hồ sơ chính mình | 403 ở cả hai rạp |
| Admin | 200 | 200, hồ sơ chính mình | 201 khi tạo, 200 khi sửa, 204 khi xóa thành công |
| Staff/manager không có phân công | 200 vì GET công khai | Không có tài khoản fixture hợp lệ với trạng thái này. Migration cấm lưu staff/manager thiếu `cinema_id`. | 403 với JWT thử nghiệm được ký riêng trong tiến trình test. |

## Ca kiểm thử và trạng thái

| Ca kiểm thử | Kỳ vọng | Trạng thái |
| --- | --- | --- |
| Đăng nhập qua API thật bằng admin, customer, staff A/B và manager A/B. Gọi `/auth/me` kèm ID của admin trong query. | Trả hồ sơ của subject trong JWT và phạm vi đúng, không có hash mật khẩu. Thiếu token trả 401. | Passed |
| Đọc các endpoint công khai Core. Kiểm tra danh sách/số đếm ghế theo phòng và bảng giá lọc theo rạp. | 200 với fixture hợp lệ. `/docs` chuyển hướng 302. Biết ID rạp khác không phải là IDOR khi endpoint có chính sách public. | Passed |
| JWT sai định dạng và JWT test đã hết hạn trên hồ sơ và đại diện ba router ghi. | `401 INVALID_TOKEN` hoặc `401 TOKEN_EXPIRED`. Có bearer challenge. Các bảng nghiệp vụ giữ nguyên. | Passed |
| Anonymous, customer, staff A/B, manager A/B, staff/manager thiếu rạp gửi payload hợp lệ đến toàn bộ 22 thao tác ghi. | 176 tổ hợp. Anonymous nhận `401 AUTH_REQUIRED`, bảy principal còn lại nhận `403 FORBIDDEN`. | Passed |
| Admin truy cập phòng dưới sai rạp, sửa ghế từ phòng khác, gửi ghế phòng khác trong batch hoặc xóa ghế bằng ID của phòng sai nhưng cùng rạp. | 404. Thêm `cinema_id` vào body sửa phòng trả 400. Snapshot các bảng trước và sau giống nhau. | Passed |
| Admin thực hiện 22 thao tác ghi qua router thật. | HTTP 201/200/204 tương ứng, xác nhận thay đổi chọn lọc trong PostgreSQL, gồm thay đổi ghế hàng loạt và xóa mềm phim. | Passed |
| `scopeToCinema` lọc dữ liệu và COUNT trước phân trang, bỏ qua `cinema_id` client gửi, tra ghế gián tiếp và từ chối ngoài rạp hoặc thiếu phân công. | Dùng lại 14 test unit và HTTP fixture của PR #13. Quan sát này chứng minh middleware hoạt động trên router kiểm thử. | Passed |
| Scope và ownership trên API vận hành thật, gồm suất chiếu, giữ ghế, booking, vé, soát vé, danh sách khán giả và báo cáo. | Kiểm tra hai rạp, lọc và COUNT, 404 ngoài rạp hoặc tài nguyên của người khác, chính sách theo vai trò và dữ liệu giữ nguyên sau khi từ chối. | Pending Integration |
| Thu hồi access token ngay khi đổi rạp, đổi vai trò hoặc khóa tài khoản. | Cần thống nhất hợp đồng với thành viên phụ trách auth. | Not Run |

Bộ bổ sung `authorization-idor.integration.test.js` dùng `createApp`, các router thật và cùng `adminWriteAccess` như server. Chỉ thay kết nối DB bằng transaction test. Các test `admin-writes.test.js`, `auth-login.integration.test.js`, `authenticate.test.js`, `authorize.test.js` và `cinema-api.integration.test.js` tiếp tục kiểm tra guard, login, OpenAPI và các lỗi quan hệ riêng. Bộ mới bổ sung payload hợp lệ, trạng thái lưu trữ và kết hợp role/quan hệ trên app đã mount đủ router.

### Kết quả hồi quy local

| Bộ kiểm tra | Pass | Fail | Skip |
| --- | ---: | ---: | ---: |
| Core API, gồm suite mới với 7 test | 113 | 0 | 0 |
| Frontend Vitest | 36 | 0 | 0 |
| Notification | 25 | 0 | 0 |
| Payment | 12 | 0 | 0 |
| Shared | 13 | 0 | 0 |
| Playwright trên Edge với Core API và seed test | 23 | 0 | 0 |
| Tổng | 222 | 0 | 0 |

Production build thành công. Lint trả mã 0 và còn cảnh báo Fast Refresh tại `client/src/components/ui/button.jsx:63`. Suite mới cũng đạt 7/7 khi thử riêng với cấu hình `CI=true` và chỉ cấp `DATABASE_URL` cho suite. Kiểm tra sau test xác nhận không còn schema fixture.

## Phát hiện và giới hạn

Không phát hiện trường hợp ghi trái quyền trong các ca đã chạy. Về JWT lỗi thời, theo mã nguồn, Core xác minh chữ ký và đọc role/rạp từ JWT khi chạy guard mutation. `/api/auth/me` đọc lại tài khoản nhưng không thu hồi token. Token đã phát có thể mang quyền cũ đến khi hết hạn. Việc thu hồi khi đổi phân công cần thống nhất cùng chủ module xác thực. Chưa có thay đổi hành vi production trong giai đoạn này.

Sau khi merge API suất chiếu và booking, bổ sung regression cho các endpoint vận hành thực tế, gồm lịch chiếu, giữ ghế, danh sách/chi tiết/hủy đặt chỗ, vé QR, soát vé, danh sách khán giả và báo cáo. Kiểm tra cả quyền theo rạp qua liên kết suất chiếu/phòng và ownership riêng của customer/guest. UI booking của PR #14 nằm ở nhánh khác.

## Chạy trên Windows PowerShell

Từ thư mục gốc, cần PostgreSQL local chạy ở cổng test, ví dụ `55487`, và Node/npm với các package trong lockfile. Tạo database riêng cho đúng lần kiểm tra. Có thể dùng lại database riêng tên `cinema_authorization_test` hoặc có hậu tố. Không cần migrate hay seed thủ công cho bộ test này. Migrations và fixture chạy trên schema tạm, sau đó rollback.

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\17\bin'
$authzDb = 'cinema_authorization_test_' + (Get-Date -Format 'yyyyMMdd_HHmmss')
& "$pgBin\createdb.exe" -h 127.0.0.1 -p 55487 -U postgres -W --maintenance-db=postgres $authzDb
if ($LASTEXITCODE -ne 0) { throw 'Tao database test that bai.' }
$authzPgSecret = Read-Host 'Mat khau PostgreSQL test' -AsSecureString
$authzPgPassword = [System.Net.NetworkCredential]::new('', $authzPgSecret).Password
$authzEncoded = [Uri]::EscapeDataString($authzPgPassword)
$env:AUTHORIZATION_TEST_DATABASE_URL = "postgresql://postgres:${authzEncoded}@127.0.0.1:55487/$authzDb"
Remove-Variable authzPgSecret,authzPgPassword,authzEncoded
try {
    node --test services/api/test/authorization-idor.integration.test.js
    if ($LASTEXITCODE -ne 0) { throw 'Authorization/IDOR test failed.' }
} finally {
    Remove-Item Env:AUTHORIZATION_TEST_DATABASE_URL
}
```

Mong đợi **7 pass**, **0 fail**, **0 skip**, gồm một suite cha và sáu ca con. Test chỉ mở HTTP trên loopback, kiểm tra tên DB và không in mật khẩu, JWT hay URL. CI hiện gọi `npm test`, tự khám phá tệp mới và cấp `DATABASE_URL` tới `cinema_test`. Khi `CI=true`, suite mới dùng URL CI này nếu chưa đặt biến riêng. Các suite tích hợp cũ vẫn có điều kiện môi trường riêng.

### Nghiệm thu qua HTTP

Để kiểm tra thủ công, giữ PowerShell đã tạo `$authzDb` và khởi động API trên database riêng đó. Dùng mật khẩu ứng dụng mới cho tài khoản mẫu khi seed.

```powershell
if ($authzDb -notmatch '^cinema_authorization_test_\d{8}_\d{6}$') { throw 'Can database nghiem thu rieng.' }
$env:NODE_ENV = 'test'
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55487'
$env:DB_NAME = $authzDb
$env:DB_USER = 'postgres'
$env:DB_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host 'Mat khau PostgreSQL test' -AsSecureString)).Password
$env:PORT = '4301'
$env:JWT_ACCESS_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
npm.cmd run migrate:latest -w @cinema/api
if ($LASTEXITCODE -ne 0) { throw 'Migration test that bai.' }
$env:SEED_USER_PASSWORD = [System.Net.NetworkCredential]::new('', (Read-Host 'Mat khau ung dung mau' -AsSecureString)).Password
try {
    npm.cmd run seed:run -w @cinema/api
    if ($LASTEXITCODE -ne 0) { throw 'Seed test that bai.' }
} finally {
    Remove-Item Env:SEED_USER_PASSWORD
}
npm.cmd run start -w @cinema/api
```

Trong cửa sổ PowerShell thứ hai, kiểm tra GET công khai và mutation thiếu token.

```powershell
$authzApi = 'http://127.0.0.1:4301'
Invoke-RestMethod "$authzApi/api/cinemas" | Select-Object -ExpandProperty pagination
curl.exe -s -o NUL -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "$authzApi/api/cinemas"
```

GET trả metadata danh sách. POST trả `401` dù body không hợp lệ vì guard chạy trước validation nghiệp vụ. Tiếp theo, dùng cùng cửa sổ để đăng nhập bằng manager mẫu và kiểm tra mutation với payload hợp lệ. Các lệnh chỉ hiển thị mã HTTP.

```powershell
$fixtureAppPassword = [System.Net.NetworkCredential]::new('', (Read-Host 'Mat khau ung dung mau da seed' -AsSecureString)).Password
try {
    $fixtureLogin = Invoke-RestMethod -Method Post -Uri "$authzApi/api/auth/login" -ContentType 'application/json' -Body (@{ email = 'manager.saomai@cinema.local'; password = $fixtureAppPassword } | ConvertTo-Json -Compress)
    $fixtureHeaders = @{ Authorization = "Bearer $($fixtureLogin.access_token)" }
    $probeBody = @{ name = 'Authorization check'; slug = 'authz-' + [guid]::NewGuid().ToString('N'); city = 'Test'; address = 'Test' } | ConvertTo-Json -Compress
    try {
        (Invoke-WebRequest -UseBasicParsing -Method Post -Uri "$authzApi/api/cinemas" -Headers $fixtureHeaders -ContentType 'application/json' -Body $probeBody).StatusCode
    } catch {
        if ($null -eq $_.Exception.Response) { throw }
        [int]$_.Exception.Response.StatusCode
    }
} finally {
    Remove-Variable fixtureAppPassword,fixtureLogin,fixtureHeaders -ErrorAction SilentlyContinue
}
```

Kỳ vọng `403` với manager và staff. Đối chiếu các thao tác hợp lệ của admin và các cặp ID sai rạp/phòng bằng suite tự động để dùng transaction rollback. Khi xong, dừng API bằng Ctrl+C và xóa `Env:DB_PASSWORD` cùng `Env:JWT_ACCESS_SECRET` khỏi cửa sổ server.
