# Nguồn dữ liệu movie catalog

Mốc tham chiếu: 08/12/2026 (Việt Nam). Dữ liệu dùng cho demo, không phải hệ thống kiểm duyệt hoặc lịch chiếu trực tiếp.

## Ngày và trạng thái dùng khi seed database mới

Từ bản cập nhật 25/12/2026, ngày/trạng thái trong database là **giả lập để kiểm thử**, thay cho mốc nguồn bên dưới. Lấy ngày chạy seed theo Asia/Ho_Chi_Minh làm D, chia 51 phim theo thứ tự nguồn thành ba nhóm 17 phim:

- Đã kết thúc: khởi chiếu D−45 đến D−29; 2 suất/phim, lịch D−14 đến D−10.
- Đang chiếu: khởi chiếu D−7 đến D−2; 4 suất/phim, lịch D đến D+8.
- Sắp chiếu: khởi chiếu D+7 đến D+12; 2 suất/phim, mở bán trước cho lịch D+14 đến D+18.

Seed `20261205000200_demo_showtimes.js` tạo 136 suất ở hai phòng/rạp mẫu, khung giờ 09:00, 12:00, 15:00, 18:00; có snapshot ghế và thời gian dọn phòng tối thiểu 20 phút. Suất đã qua có trạng thái `completed`; suất tương lai `on_sale`. Seed booking chọn suất còn cách ít nhất 24 giờ để demo hủy vé.

Chạy lại seed giữ nguyên phim/suất đã tồn tại, không tự dời lịch có vé. Các mốc tương đối chỉ được áp dụng khi tạo dữ liệu mới. Không cần migration schema mới; Compose chạy migration và seed tự động khi khởi động. Poster, trailer và các thông tin nội dung được giữ nguyên.

## Snapshot nguồn ban đầu

- 51 phim, 15 thể loại, 90 quan hệ.
- `now_showing`: dựa trên danh mục đang chiếu Moveek ngày 08/12/2026: https://moveek.com/dang-chieu/ . `ended`: giả định demo cho các phim cũ không xuất hiện trong danh mục này, không xác nhận đã ngừng chiếu ở mọi rạp.
- `coming_soon`: ngày phát hành dự kiến sau 08/12/2026.
- `language`: ngôn ngữ gốc suy luận từ quốc gia/diễn viên, không biểu thị phiên bản lồng tiếng/phụ đề từng suất; thiếu chắc chắn để null.
- `description`: tóm tắt viết lại, không sao chép nguyên văn.
- Poster: ảnh được tải lên Cloudinary để phục vụ dữ liệu demo. Trailer: URL embed YouTube được bổ sung cho từng phim; chưa kiểm tra toàn bộ khả năng phát và tính đúng phim của các URL này. Các trường còn thiếu để null.
- Một số nguồn hiển thị 13/16/18/C18; chuẩn hóa thành T13/T16/T18. Các nhãn tuổi từ trang tổng hợp chưa phải xác nhận độc lập của cơ quan phân loại.

| Phim | Nguồn chính | Nguồn bổ sung | Ghi chú |
|---|---|---|---|
| Hành Trình Bất Hảo | [Chi tiết](https://rapchieuphim.com/phim/hanh-trinh-bat-hao) | [Nguồn 1](https://moveek.com/phim/hanh-trinh-bat-hao/), [Nguồn 2](https://soiphim.com/phim/hanh-trinh-bat-hao) | Ngày 04/09 theo Moveek; Rạp Chiếu Phim ghi 01/09. |
| Một Đêm Duy Nhất | [Chi tiết](https://rapchieuphim.com/phim/mot-dem-duy-nhat) |  |  |
| Ma Tù | [Chi tiết](https://rapchieuphim.com/phim/ma-tu) |  |  |
| Hope Vùng Tử Địa | [Chi tiết](https://rapchieuphim.com/phim/hope-vung-tu-dia) |  |  |
| Cổ Thuật Hắc Ngải | [Chi tiết](https://rapchieuphim.com/phim/co-thuat-hac-ngai) |  | Ngày 10/09 theo chi tiết; Moveek ghi 11/09. |
| Bát Tiên! Truy Tìm Lưu Ly Đăng | [Chi tiết](https://www.galaxycine.vn/dat-ve/all-wishes-come-true/) |  |  |
| Bùa Yêu: Bí Mật Gia Tộc | [Chi tiết](https://rapchieuphim.com/phim/bua-yeu-bi-mat-gia-toc) |  |  |
| Mãi Nợ Một Lời Tạm Biệt | [Chi tiết](https://rapchieuphim.com/phim/mai-no-mot-loi-tam-biet) |  |  |
| Tế Nhi Cải Mệnh | [Chi tiết](https://rapchieuphim.com/phim/te-nhi-cai-menh) |  |  |
| Bóng Ma Nhà Hát | [Chi tiết](https://rapchieuphim.com/phim/bong-ma-nha-hat) |  |  |
| Vùng Đất Quỷ Dữ 2026 | [Chi tiết](https://rapchieuphim.com/phim/vung-dat-quy-du) | [Nguồn 1](https://moveek.com/phim/vung-dat-quy-du-2026/) |  |
| Yêu Nhân Thần Thám: Kỳ Án Trường An | [Chi tiết](https://rapchieuphim.com/phim/yeu-nhan-than-tham-ky-an-truong-an) |  |  |
| Marnie Yêu Dấu | [Chi tiết](https://rapchieuphim.com/phim/marnie-yeu-dau) |  |  |
| Trại Buôn Người | [Chi tiết](https://rapchieuphim.com/phim/trai-buon-nguoi) |  |  |
| Út Lan 2 | [Chi tiết](https://rapchieuphim.com/phim/ut-lan-2) |  |  |
| Thần Sư Chung Quỳ: Linh Giới Đại Chiến | [Chi tiết](https://rapchieuphim.com/phim/than-su-chung-quy-linh-gioi-dai-chien) |  |  |
| Scotty: Giải Cứu Hoàng Thượng | [Chi tiết](https://rapchieuphim.com/phim/scotty-giai-cuu-hoang-thuong) |  |  |
| Quyết Cua Anh Này | [Chi tiết](https://rapchieuphim.com/phim/quyet-cua-anh-nay) |  |  |
| Trái Tim Quái Thú | [Chi tiết](https://rapchieuphim.com/phim/trai-tim-quai-thu) |  |  |
| Án Mạng Xém Hoàn Hảo | [Chi tiết](https://rapchieuphim.com/phim/an-mang-xem-hoan-hao) | [Nguồn 1](https://www.galaxycine.vn/dat-ve/an-mang-xem-hoan-hao/) | Thể loại Hài, Bí ẩn suy ra từ nội dung phim; trang chi tiết không liệt kê. |
| Quỷ Ăn Tạng 4: Hổ Tinh | [Chi tiết](https://rapchieuphim.com/phim/quy-an-tang-4-ho-tinh) |  |  |
| Người Mẹ Khác | [Chi tiết](https://rapchieuphim.com/phim/nguoi-me-khac) |  |  |
| Chuyện Tình Khau Vai | [Chi tiết](https://rapchieuphim.com/phim/chuyen-tinh-khau-vai) |  |  |
| Verity: Bí Mật Bị Chôn Vùi | [Chi tiết](https://rapchieuphim.com/phim/verity-bi-mat-bi-chon-vui) |  |  |
| Shaun The Sheep: Quái Lạ Ghé Nhà | [Chi tiết](https://rapchieuphim.com/phim/shaun-the-sheep-quai-la-ghe-nha) |  |  |
| Street Fighter | [Chi tiết](https://rapchieuphim.com/phim/street-fighter) |  |  |
| Cá Voi Nuốt Chửng | [Chi tiết](https://rapchieuphim.com/phim/ca-voi-nuot-chung) |  |  |
| Cõi Nguyền | [Chi tiết](https://rapchieuphim.com/phim/coi-nguyen) |  |  |
| Gia Đình x Điệp Viên Mã: Trắng | [Chi tiết](https://rapchieuphim.com/phim/gia-dinh-x-diep-vien-ma-trang) | [Nguồn 1](https://rapchieuphim.com/phim-thang-10-2026) | Ngày chiếu lại lấy từ lịch tháng 10; trang chi tiết ghi ngày phát hành gốc 10/02/2024. |
| Khi Thần Chết Đổ Chuông | [Chi tiết](https://rapchieuphim.com/phim/khi-than-chet-do-chuong) |  |  |
| Chàng Mèo Mang Mũ | [Chi tiết](https://rapchieuphim.com/phim/chang-meo-mang-mu) |  |  |
| Godzilla Trừ Không | [Chi tiết](https://rapchieuphim.com/phim/godzilla-tru-khong) |  |  |
| Thiên Đường Tăm Tối | [Chi tiết](https://rapchieuphim.com/phim/thien-duong-tam-toi) |  |  |
| Bò Sữa Bay | [Chi tiết](https://rapchieuphim.com/phim/bo-sua-bay) |  |  |
| Ngày Con Còn Mẹ | [Chi tiết](https://rapchieuphim.com/phim/ngay-con-con-me) |  |  |
| Kẻ Hồi Sinh | [Chi tiết](https://rapchieuphim.com/phim/ke-hoi-sinh) |  |  |
| Thám Tử Siêu Mông: Ngôi Sao Và Mặt Trăng | [Chi tiết](https://rapchieuphim.com/phim/phim-dien-anh-tham-tu-sieu-mong-ngoi-sao-va-mat-trang) |  |  |
| Thòng Lọng Ma: Quỷ Cái Đòi Mạng | [Chi tiết](https://rapchieuphim.com/phim/thong-long-ma-quy-cai-doi-mang) |  |  |
| Kiến Lé Phiêu Lưu Ké | [Chi tiết](https://rapchieuphim.com/phim/kien-le-phieu-luu-ke) |  |  |
| Ma Mút Con Vượt Kỷ Băng Hà | [Chi tiết](https://rapchieuphim.com/phim/ma-mut-con-vuot-ky-bang-ha) | [Nguồn 1](https://vnpay.vn/ve-xem-phim/phim-hot/lich-phim-thang-11-2026) | Ngày 20/11 theo lịch Rạp Chiếu Phim và Moveek; VNPAY ghi 16/11. |
| Trại Giam Hạnh Phúc | [Chi tiết](https://www.galaxycine.vn/dat-ve/trai-giam-hanh-phuc/) |  | 20/11 là khởi chiếu chính thức; Galaxy ghi ngày chiếu sớm 18/11. |
| Mẹ Mìn: Giao Kèo Với Quỷ | [Chi tiết](https://www.galaxycine.vn/dat-ve/me-min/) |  | 112 phút và 02/12 theo Galaxy; Moveek ghi 113 phút. |
| Bắt Cá Ba Tay | [Chi tiết](https://www.galaxycine.vn/dat-ve/bat-ca-ba-tay/) |  | Ngày phát hành chính thức 04/12; Galaxy ghi ngày chiếu sớm 03/12. Thời lượng 119 theo Galaxy. |
| Túy Đao Độc Hành | [Chi tiết](https://rapchieuphim.com/phim/tuy-dao-doc-hanh) |  |  |
| Con Mắt Thứ Ba | [Chi tiết](https://www.bhdstar.vn/phim/soi-chi-do) | [Nguồn 1](https://moveek.com/phim/con-mat-thu-ba/?date=2026-12-08) | 125 phút theo BHD/Beta, Moveek ghi 124. |
| Wildwood: Lời Tiên Tri Của Khu Rừng | [Chi tiết](https://rapchieuphim.com/phim/wildwood-loi-tien-tri-cua-khu-rung) |  |  |
| Phi Vụ Bông Tuyết Vàng | [Chi tiết](https://rapchieuphim.com/phim/phi-vu-bong-tuyet-vang) |  |  |
| Pororo: Giải Cứu Lâu Đài Bánh Kẹo | [Chi tiết](https://rapchieuphim.com/phim/pororo-giai-cuu-lau-dai-banh-keo) |  |  |
| Khởi Nguyên Giáng Sinh | [Chi tiết](https://rapchieuphim.com/phim/khoi-nguyen-giang-sinh) |  |  |
| Uranus 2324 - Phiên Bản Đặc Biệt | [Chi tiết](https://rapchieuphim.com/phim/uranus-2324-phien-ban-dac-biet) |  |  |
| Dune: Hành Tinh Cát - Phần Ba | [Chi tiết](https://rapchieuphim.com/phim/dune-hanh-tinh-cat-phan-3) | [Nguồn 1](https://moveek.com/phim-thang-12-2026/) | Ngày 18/12 theo Moveek; trang chi tiết ghi 15/12. Thời lượng, nhãn tuổi theo nguồn hiện có, có thể thay đổi trước ngày phát hành. |

## Sử dụng

Từ thư mục gốc repo, cấu hình kết nối database rồi chạy `npm run migrate:latest -w @cinema/api` và `npm run seed:run -w @cinema/api`. Seed giữ `onConflict().ignore()`: không xóa hoặc ghi đè phim đã tồn tại. Nếu cần database chỉ có dữ liệu mới, dùng database dev sạch và chạy toàn bộ migration/seed theo thứ tự phụ thuộc. Không tự động xóa dữ liệu cũ vì lịch chiếu hoặc đặt vé có thể tham chiếu ID phim.
