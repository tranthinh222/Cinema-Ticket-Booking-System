# Cinema Ticket Booking System

Web Programming course project – an online movie ticket booking platform for a cinema chain in Vietnam.

> Đồ án môn Lập trình Web – Hệ thống đặt vé xem phim trực tuyến.

## Cấu trúc thư mục

```
.
├── client/                # SPA React (Vite, Tailwind CSS, shadcn/ui)
├── services/
│   ├── api/               # Dịch vụ lõi: xác thực, rạp, phim, suất chiếu, đặt vé, báo cáo
│   ├── payment/           # Dịch vụ thanh toán giả lập
│   └── notification/      # Dịch vụ thông báo: email, vé điện tử QR
└── packages/
    └── shared/            # Schema zod và hằng số dùng chung FE/BE
```

Dự án dùng **npm workspaces**: chỉ cần chạy `npm install` một lần ở thư mục gốc.

## Yêu cầu

- Node.js >= 22
- npm >= 10

## Cài đặt và chạy

```bash
npm install        # cài dependency cho tất cả workspace
npm run dev        # chạy client tại http://localhost:5173
npm run build      # build tất cả workspace
npm run lint       # lint tất cả workspace
npm test           # chạy test tất cả workspace
```

Chạy lệnh cho một workspace cụ thể:

```bash
npm run <script> -w client
npm run <script> -w @cinema/api
```

Thêm component shadcn/ui (chạy trong thư mục `client`):

```bash
npx shadcn@latest add <component>
```

## Quy trình làm việc

- Không push trực tiếp lên `main`; tạo nhánh mới (`feature/...`, `fix/...`) và mở Pull Request.
- Mỗi Pull Request cần ít nhất 1 thành viên review trước khi merge.
- Không commit bí mật (mật khẩu, khóa JWT, API key); dùng biến môi trường và chỉ commit `.env.example`.
