# Báo cáo kiểm thử hiệu năng Core API bằng Autocannon

**Ngày 28/12/2026 · PASS 12/12 trường hợp.** Trong 820 kết quả đã ghi nhận, tất cả đều là HTTP 200.
Không ghi nhận lỗi mạng, timeout hoặc HTTP 429. Ở mức Moderate, danh sách phim có P95 cao nhất
(32.083 ms). Phạm vi kết luận là môi trường Docker Desktop local với tốc độ phát yêu cầu có giới hạn.

## 1. Mục tiêu và phạm vi

Đánh giá độ trễ và thông lượng của bốn API đọc công khai khi tăng từ 1 lên 5 rồi 10 kết nối.
Dùng health làm mốc so sánh với các truy vấn danh mục trên dữ liệu seed. Kiểm tra cả mã HTTP,
lỗi kết nối và timeout. PASS là tiêu chí hoàn thành phép đo ở mục 5. Đợt này không đặt ngưỡng SLA về độ trễ.

## 2. Công cụ và môi trường thực nghiệm

Autocannon chạy trên máy Windows, phát yêu cầu HTTP tới Core API và ghi nhận từng phản hồi.
Thư viện được cài dưới dạng devDependency ở workspace gốc.

| Thuộc tính | Giá trị ghi nhận |
|---|---|
| Lượt đo | `cinema-bench-753b0d71f8011563`, chế độ `full` |
| Thời gian UTC ngày 28/12/2026 | 00:57:53.510 – 01:02:56.289, gồm thời gian nghỉ sau bước kiểm tra ban đầu |
| Git HEAD khi chạy | `40ec23f89d6f19cfc8903a4ec88df2036d08dae3` (commit nền, script chưa commit) |
| Máy phát tải | Windows x64, Node.js 26.13.1, Autocannon 8.0.0 |
| Docker Desktop | Linux containers, Docker Compose 5.8.1 |
| Core API và DB | Node.js 22.24.0, PostgreSQL 17.12 |
| Địa chỉ của lượt đo | `http://127.0.0.1:50840` (cổng cấp động) |

Nguồn đối chiếu là hai tệp cùng tên lượt đo, đuôi `.json` và `.md` trong `test-results/`.
Bảng bên dưới chỉ dùng lượt đầy đủ này. Các tệp thô được giữ ngoài Git.

### Kiến trúc cô lập

```text
Node.js trên máy local → HTTP 127.0.0.1:cổng động → Core API :3000
                                                       ↓
                                         PostgreSQL 17 → volume data
```

Mỗi lệnh tạo một project `cinema-bench-<mã ngẫu nhiên>` bằng
[Compose riêng](../docker/compose.benchmark.yml). Chỉ API được publish trên loopback.
PostgreSQL dùng database cinema_benchmark và volume theo project, không publish cổng.
Script dùng Docker Desktop Linux engine qua named pipe trên Windows hoặc socket Docker local trên Linux.
Không nhận URL, tên miền, endpoint hay biến kết nối DB từ CLI. Các khóa test sinh ngẫu nhiên mỗi lần.
Dùng Dockerfile Node 22 có sẵn, cấu hình runtime mặc định của image, chạy migration và seed Core
trên DB mới. Không khởi động Payment, Notification hay frontend.
Cấu hình E2E hiện có dùng chung tên image và khởi động thêm dịch vụ nên không dùng ở đây.

## 3. API được chọn

| GET | Mục đích và kiểm tra trước khi đo |
|---|---|
| `/api/health` | Mốc HTTP không truy vấn DB, yêu cầu status bằng ok |
| `/api/movies` | Danh sách có phân trang và thể loại, phải có phim |
| `/api/movies/{slug}` | Tra cứu một phim, dùng slug đầu tiên từ danh sách và đối chiếu phản hồi |
| `/api/cinemas` | Truy vấn danh sách rạp có phân trang, phải có rạp |

Health và rạp có trong OpenAPI. Hai GET phim được xác nhận qua
[router](../services/api/src/movie-catalog/router.js) gắn dưới `/api`, chưa có trong OpenAPI.
Bỏ qua lịch chiếu vì [listShowtimes](../services/api/src/showtimes/store.js) gọi
`syncLifecycleStatuses()` có thể ghi DB. Không đăng nhập, đặt vé, gọi webhook hoặc dịch vụ bên ngoài.

Chi tiết phim trong cả ba mức dùng cùng đường dẫn `/api/movies/uranus-2324-phien-ban-dac-biet`.

## 4. Kịch bản và cách chạy

| Lượt | Kết nối | Giây mỗi endpoint | Trần request/s | Nghỉ trước lượt kế tiếp cùng mức |
|---|---:|---:|---:|---:|
| Smoke | 1 | 5 | 1 | 3 s |
| Baseline | 5 | 10 | 5 | 3 s |
| Moderate | 10 | 15 | 10 | 40 s |

Chạy tuần tự theo mức rồi theo endpoint, nghỉ 3 s trước baseline và 40 s trước moderate.
Pipelining = 1. Mỗi kết nối tối đa 1 request/s để giữ nguyên
[rate limiter](../services/api/src/middlewares/rateLimit.js) 300 request/phút/IP.
Các kết nối có thể phát cùng lúc. Kiểm tra cả bốn API trước, sau đó warm-up bằng một GET
kiểm tra dữ liệu trước từng lượt. Các GET này nằm ngoài thống kê.
Không theo redirect. Yêu cầu dừng ngay khi nhận mã khác 200 (kể cả 429), lỗi kết nối
hoặc timeout 4 s. Autocannon hoàn tất dừng theo chu kỳ lấy mẫu, có thể còn request đang xử lý.

## 5. Cách tính và kiểm tra chỉ số

[Script đo](../scripts/benchmark/benchmark.mjs) sử dụng các trường sau của Autocannon 8.0.0.

| Chỉ số | Cách tính và ý nghĩa |
|---|---|
| sent | Bộ đếm `requests.sent` phía phát tải. Không xác nhận máy chủ đã nhận hay xử lý xong từng yêu cầu. |
| total | `requests.total + errors`, gồm số phản hồi HTTP hoàn tất và số lỗi Autocannon ghi nhận. |
| ok và RPS | Số HTTP 200 trong `statusCodeStats` và số đó chia cho thời lượng đo thực tế tính bằng giây. |
| B/s | `throughput.total / duration`. Với `excludeErrorStats: true`, Autocannon cộng byte phản hồi 2xx, gồm cả phần đầu HTTP. |
| non2xx | Số phản hồi ngoài nhóm 2xx. Chỉ mã 200 đáp ứng yêu cầu của bốn API này. |
| errors và timeouts | Lỗi do Autocannon ghi nhận đã bao gồm timeout. Không cộng timeout lần thứ hai. |
| errorPct | `100 × (total − ok) / total` khi total dương. |
| valid | Có ít nhất một HTTP 200, `ok = total` và thời lượng thực tế đạt thời lượng đặt trước. |

**Độ trễ** được lấy từ sự kiện `response` cho HTTP 200, làm tròn từng mẫu đến 0.001 ms rồi tính
trung bình cộng (TB). Với n mẫu xếp tăng dần, P50, P95 và P99 lần lượt là phần tử ở vị trí
`ceil(n × p / 100)` với p bằng 50, 95 và 99, đếm từ 1. Cách tính này dùng trực tiếp P95.
Ví dụ với 150 mẫu, ba vị trí là 75, 143 và 149.

**Đối chiếu dữ liệu.** Báo cáo Markdown tạo lại từ JSON khớp cả hai bảng và metadata.
RPS tính lại khớp cả 12 dòng. B/s nhân thời lượng cho kết quả phù hợp với số byte nguyên
trong sai số làm tròn. Cả 12 dòng đều có P50 ≤ P95 ≤ P99. Hai tệp không lưu tổng byte gốc
hay từng mẫu độ trễ nên chỉ có thể xác minh công thức và tính nhất quán, không thể tính lại độc lập
toàn bộ các phân vị hoặc thông lượng từ dữ liệu gốc.

## 6. Kết quả thực nghiệm

Thời lượng dưới đây tính bằng giây thực tế. TB và các phân vị tính bằng ms. Dấu chấm là dấu thập phân.
Mỗi dòng là một lượt GET riêng. Không cộng RPS của các lượt chạy tuần tự.

| Mức | API | Giây | sent | total | ok | RPS | B/s | TB | P50 | P95 | P99 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Smoke | Health | 5.04 | 6 | 5 | 5 | 0.992 | 397.817 | 3.681 | 3.753 | 4.990 | 4.990 |
| Smoke | Danh sách phim | 5.06 | 6 | 5 | 5 | 0.988 | 16030.632 | 7.214 | 7.475 | 8.132 | 8.132 |
| Smoke | Chi tiết phim | 5.04 | 6 | 5 | 5 | 0.992 | 1632.937 | 5.701 | 5.325 | 7.251 | 7.251 |
| Smoke | Danh sách rạp | 5.03 | 6 | 5 | 5 | 0.994 | 5857.853 | 6.596 | 6.797 | 8.276 | 8.276 |
| Baseline | Health | 10.11 | 55 | 50 | 50 | 4.946 | 1983.185 | 4.383 | 4.315 | 6.376 | 6.790 |
| Baseline | Danh sách phim | 10.06 | 55 | 50 | 50 | 4.970 | 80629.225 | 12.135 | 10.535 | 21.929 | 23.166 |
| Baseline | Chi tiết phim | 10.11 | 55 | 50 | 50 | 4.946 | 8139.466 | 9.308 | 9.151 | 12.742 | 13.028 |
| Baseline | Danh sách rạp | 10.11 | 55 | 50 | 50 | 4.946 | 29144.411 | 8.654 | 8.015 | 13.287 | 19.445 |
| Moderate | Health | 15.15 | 160 | 150 | 150 | 9.901 | 3970.297 | 6.533 | 5.445 | 14.469 | 17.743 |
| Moderate | Danh sách phim | 15.13 | 160 | 150 | 150 | 9.914 | 160831.989 | 18.756 | 17.474 | 32.083 | 46.236 |
| Moderate | Chi tiết phim | 15.14 | 160 | 150 | 150 | 9.908 | 16301.123 | 13.366 | 12.508 | 19.795 | 24.612 |
| Moderate | Danh sách rạp | 15.14 | 160 | 150 | 150 | 9.908 | 58378.402 | 12.272 | 11.570 | 20.766 | 26.626 |

### Phân bố phản hồi và lỗi

| Mức | sent | total | HTTP 200 | sent − total | non2xx | errors | timeouts | errorPct | valid |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Smoke | 24 | 20 | 20 | 4 | 0 | 0 | 0 | 0% | 4/4 |
| Baseline | 220 | 200 | 200 | 20 | 0 | 0 | 0 | 0% | 4/4 |
| Moderate | 640 | 600 | 600 | 40 | 0 | 0 | 0 | 0% | 4/4 |
| **Tổng** | **884** | **820** | **820** | **64** | **0** | **0** | **0** | **0%** | **12/12** |

Trong từng lượt, `sent − total` lần lượt bằng 1, 5 hoặc 10, trùng với số kết nối.
Autocannon đếm lần phát yêu cầu và lần hoàn tất riêng. Khi hết thời gian, công cụ chốt bộ đếm
và đóng kết nối mà không chờ mọi phản hồi. Chênh lệch này phù hợp với khả năng còn yêu cầu
đang xử lý khi kết thúc. Hai tệp không xác định được kết quả cuối của 64 yêu cầu chênh lệch.
Không gán chúng vào nhóm thành công, lỗi hoặc timeout. Tỷ lệ lỗi 0% áp dụng cho 820 kết quả
được ghi nhận. Các GET kiểm tra và warm-up nằm ngoài cả hai bộ đếm.

## 7. So sánh Baseline và Moderate

Mức thay đổi tương đối bằng `100 × (Moderate / Baseline − 1)`, tính từ số liệu ở mục 6.

| API | RPS Baseline → Moderate | Δ B/s | Δ TB | Δ P95 (ms) | Δ P95 (%) | Δ P99 |
|---|---:|---:|---:|---:|---:|---:|
| Health | 4.946 → 9.901 | +100.20% | +49.05% | +8.093 | +126.93% | +161.31% |
| Danh sách phim | 4.970 → 9.914 | +99.47% | +54.56% | +10.154 | +46.30% | +99.59% |
| Chi tiết phim | 4.946 → 9.908 | +100.27% | +43.60% | +7.053 | +55.35% | +88.92% |
| Danh sách rạp | 4.946 → 9.908 | +100.31% | +41.81% | +7.479 | +56.29% | +36.93% |

**Thông lượng.** Khi trần phát tăng từ 5 lên 10 request/s, RPS quan sát tăng từ
4.946–4.970 lên 9.901–9.914. B/s xấp xỉ gấp đôi ở mỗi API. Ở Moderate,
danh sách phim đạt 160831.989 B/s, trong khi health đạt 3970.297 B/s dù RPS gần nhau.
Khác biệt về số byte trên mỗi phản hồi giải thích vì sao không thể xếp hạng tốc độ xử lý chỉ bằng B/s.

**Độ trễ.** P50 tăng ở cả bốn API. Danh sách phim có TB cao nhất ở cả ba mức.
Từ Baseline sang Moderate, P50 của API này tăng từ 10.535 lên 17.474 ms,
P95 từ 21.929 lên 32.083 ms và P99 từ 23.166 lên 46.236 ms.
Đây là mức tăng P95 tuyệt đối lớn nhất (+10.154 ms). Health tăng P95 mạnh nhất theo tỷ lệ
(+126.93%) do mốc ban đầu thấp, nhưng vẫn có P95 thấp nhất ở Moderate.
Riêng Smoke, danh sách rạp có P95 cao nhất (8.276 ms). Với chỉ 5 mẫu mỗi API, P95 và P99
đều chọn mẫu lớn nhất nên chưa đủ để so sánh độ ổn định.

**Lỗi và timeout.** Cả 12 dòng đều chỉ có mã 200, không có 429, lỗi kết nối hay timeout 4 s.
Việc kiểm tra nội dung JSON diễn ra trước phép đo. Trong lượt đo, tiêu chí thành công dựa trên
mã HTTP, không xác thực lại nội dung từng phản hồi.

## 8. Tái hiện trên Windows PowerShell

Dùng Git, Node.js >= 22, npm và Docker Desktop đang chạy Linux containers. Mở PowerShell
tại thư mục gốc repo có đủ script benchmark. Trên bản checkout sạch, chạy `npm.cmd ci`
để cài theo lockfile, bao gồm devDependencies. Không cần tạo tệp .env.

```powershell
npm.cmd run test:benchmark
if ($LASTEXITCODE -ne 0) { throw 'Unit test failed' }

# Lệnh full đã bao gồm Smoke, Baseline và Moderate.
npm.cmd run benchmark
if ($LASTEXITCODE -ne 0) { throw 'Benchmark failed' }

# Nhập đúng tên project in ở đầu lần chạy, không dùng file smoke gần nhất.
$project = Read-Host 'Project (cinema-bench-...)'
$base = Join-Path 'test-results' $project
$result = Get-Content -Raw -Encoding UTF8 "$base.json" | ConvertFrom-Json
if ($result.meta.mode -ne 'full' -or $result.meta.status -ne 'PASS' -or
    $result.rows.Count -ne 12 -or @($result.rows | Where-Object { -not $_.valid }).Count) {
    throw 'Invalid or incomplete full run'
}
$result.rows | Format-Table scenario,endpoint,sent,total,ok,okRps,p95Ms,errorPct
$result.rows | Measure-Object -Property ok -Sum
Get-Content -Encoding UTF8 "$base.md"
```

Để chỉ kiểm tra nhanh bốn API, dùng `npm.cmd run benchmark:smoke` riêng. Mỗi lần chạy tạo
project và cổng mới. [Script điều phối](../scripts/benchmark/run.mjs) ghi JSON và Markdown
sau từng lượt, sau đó gọi `compose stop` khi kết thúc. Container đã dừng, image và volume vẫn
chiếm dung lượng. Không dùng số 820 làm điều kiện bắt buộc cho lần chạy mới vì thời điểm
chốt mẫu có thể thay đổi.

## 9. Giới hạn, hướng khảo sát và kết luận

- Mỗi tổ hợp chỉ được đo một lần, theo thứ tự cố định. Baseline và Moderate khác cả thời lượng
  lẫn số kết nối. P99 của Baseline là mẫu lớn nhất trong 50 mẫu. Cần lặp lại cùng kịch bản,
  ghi nhận CPU/RAM cấp cho Docker, trạng thái cache và tải nền để đánh giá độ biến động.
- Ưu tiên khảo sát danh sách phim bằng cách đo riêng thời gian chờ pool, truy vấn SQL,
  ghép thể loại, tuần tự hóa JSON và kích thước phản hồi. Chỉ cân nhắc điều chỉnh chỉ mục,
  phân trang hoặc trường trả về sau khi có profiling và phép đo đối chứng.
- Máy phát tải và dịch vụ dùng chung tài nguyên local. Dữ liệu seed, các lượt GET riêng lẻ
  và kết nối HTTP không đại diện cho hành vi người dùng, lưu lượng hỗn hợp hay hạ tầng production.

**Kết luận.** Cả 12 lượt đạt tiêu chí ở mục 5. Danh sách phim là API nên khảo sát trước
do có P95 và P99 cao nhất ở Moderate. Chưa có bằng chứng xác định điểm nghẽn.
Giới hạn tốc độ phát tải không cho phép suy ra công suất tối đa hoặc số người dùng đồng thời.
