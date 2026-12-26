// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AuthProvider } from "@/auth/auth-provider";
import { routes } from "@/app/routes";
import { BookingProvider } from "@/features/booking/booking-provider";
import { OrderSummary } from "@/components/booking/order-summary";
import { bookingNavigation, LAST_BOOKING_STORAGE_KEY } from "@/pages/booking";

const SAMPLE_COMBOS = [
  {
    id: 1,
    name: "Combo Sao Mai",
    description: "1 bắp rang + 1 nước ngọt",
    image_url: null,
    price: 65000,
    is_active: true,
  },
  {
    id: 2,
    name: "Combo Hải Âu",
    description: "1 bắp lớn + 2 nước ngọt",
    image_url: null,
    price: 99000,
    is_active: true,
  },
];

const SAMPLE_PRICES = [
  { id: 1, cinema_id: null, format: "2D", seat_type: "standard", day_type: "weekday", price: 65000 },
  { id: 2, cinema_id: 1, format: "2D", seat_type: "standard", day_type: "weekday", price: 60000 },
  { id: 3, cinema_id: null, format: "2D", seat_type: "couple", day_type: "weekday", price: 120000 },
];

let router;

beforeEach(() => {
  vi.stubGlobal("scrollTo", vi.fn());
});

afterEach(() => {
  cleanup();
  router?.dispose();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

function renderBookingRoute(entry) {
  router = createMemoryRouter(routes, { initialEntries: [entry] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("booking flow UI (CTBS-98)", () => {
  it("completes combo selection, customer validation, and live VND summary", async () => {
    const redirectSpy = vi.spyOn(bookingNavigation, "redirect").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options = {}) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/combos") {
          return new Response(
            JSON.stringify({ data: SAMPLE_COMBOS, pagination: { page: 1, total: 2, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (path === "/api/ticket-prices") {
          return new Response(
            JSON.stringify({ data: SAMPLE_PRICES, pagination: { page: 1, total: 3, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (path === "/api/bookings" && options.method === "POST") {
          return new Response(
            JSON.stringify({
              booking: { id: 101, code: "BK101XYZ", status: "pending", total_amount: 245000 },
              seats: [],
              combos: [],
              payment: {
                transaction_id: 501,
                status: "pending",
                amount: 245000,
                checkout_url: "http://localhost:3001/payments/501?token=mock",
              },
            }),
            { status: 201, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected path: ${path}`);
      }),
    );

    renderBookingRoute({
      pathname: "/booking/12",
      state: {
        showtime: {
          id: 12,
          movieTitle: "Phim Thử Nghiệm",
          cinemaId: 1,
          cinemaName: "Rạp mẫu Sao Mai",
          roomName: "Phòng mẫu 01",
          format: "2D",
          startsAt: "2026-12-16T19:00:00+07:00", // Wednesday -> weekday
        },
        holdId: 44,
        holdToken: "hold-token-44",
        seats: [
          { seatId: 1, rowLabel: "A", columnNumber: 1, seatType: "standard", span: 1 },
          { seatId: 2, rowLabel: "C", columnNumber: 1, seatType: "couple", span: 2 },
        ],
      },
    });

    await screen.findByRole("heading", { name: "Đặt vé xem phim" });
    await screen.findByText("Combo Sao Mai");

    // Seat prices loaded via @cinema/shared/pricing: 60.000 (cinema 1 local) + 120.000 (global couple) = 180.000
    const summaryAside = screen.getByRole("complementary", { name: "Tóm tắt đơn hàng" });
    expect(summaryAside.textContent).toContain("180.000");
    expect(summaryAside.textContent).toContain("A1");
    expect(summaryAside.textContent).toContain("C1");

    // Step 1: Increment Combo Sao Mai twice (130.000) and decrement once (65.000)
    const addSaoMai = screen.getByRole("button", { name: "Tăng số lượng Combo Sao Mai" });
    fireEvent.click(addSaoMai);
    fireEvent.click(addSaoMai);
    expect(screen.getByLabelText("Số lượng Combo Sao Mai").textContent).toBe("2");
    expect(summaryAside.textContent).toContain("130.000");
    expect(summaryAside.textContent).toContain("310.000");

    fireEvent.click(screen.getByRole("button", { name: "Giảm số lượng Combo Sao Mai" }));
    expect(screen.getByLabelText("Số lượng Combo Sao Mai").textContent).toBe("1");
    expect(summaryAside.textContent).toContain("245.000");

    // Move to Step 2
    fireEvent.click(screen.getByRole("button", { name: /Tiếp tục nhập thông tin/ }));
    await screen.findByRole("heading", { name: "Bước 2: Thông tin khách hàng" });

    // Submit blank form -> stays on Step 2 with validation alerts
    fireEvent.click(screen.getByRole("button", { name: /Xem tóm tắt đơn/ }));
    const alerts = await screen.findAllByRole("alert");
    expect(alerts.length).toBeGreaterThanOrEqual(3);
    expect(screen.getByRole("heading", { name: "Bước 2: Thông tin khách hàng" })).toBeTruthy();

    // Fill valid customer details and proceed to Step 3
    fireEvent.change(screen.getByLabelText(/Họ và tên/), { target: { value: "Đặng Thái Hòa" } });
    fireEvent.change(screen.getByLabelText(/Email nhận vé/), { target: { value: "hoa@example.com" } });
    fireEvent.change(screen.getByLabelText(/Số điện thoại/), { target: { value: "0901234567" } });
    fireEvent.click(screen.getByRole("button", { name: /Xem tóm tắt đơn/ }));

    await screen.findByRole("heading", { name: "Bước 3: Tóm tắt đơn đặt vé" });
    expect(screen.getByText("Đặng Thái Hòa")).toBeTruthy();
    expect(screen.getByText("hoa@example.com")).toBeTruthy();
    expect(screen.getByText("Combo Sao Mai × 1")).toBeTruthy();
    expect(screen.getByText(/245\.000/)).toBeTruthy();

    // Confirm booking -> calls POST /api/bookings, renders confirmation banner, and redirects to checkout_url
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đặt vé" }));
    const confirmationTitle = await screen.findByText("Đơn đặt vé đã sẵn sàng xác nhận");
    const statusBanner = confirmationTitle.closest('[role="status"]');
    expect(statusBanner).toBeTruthy();
    expect(statusBanner.textContent).toContain("245.000");
    expect(redirectSpy).toHaveBeenCalledWith("http://localhost:3001/payments/501?token=mock");
    redirectSpy.mockRestore();
  });

  it("handles empty seat state and recovers when combo API fails then retries", async () => {
    let comboRequests = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/combos") {
          comboRequests += 1;
          if (comboRequests === 1) {
            return new Response(JSON.stringify({ message: "upstream error" }), {
              status: 500,
              headers: { "content-type": "application/json" },
            });
          }
          return new Response(
            JSON.stringify({ data: [SAMPLE_COMBOS[1]], pagination: { page: 1, total: 1, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (path === "/api/ticket-prices") {
          return new Response(
            JSON.stringify({ data: [], pagination: { page: 1, total: 0, totalPages: 0 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected path: ${path}`);
      }),
    );

    renderBookingRoute("/booking");
    await screen.findByRole("heading", { name: "Đặt vé xem phim" });

    // Empty seat notice shown gracefully
    expect(screen.getByText(/Chưa có ghế được giữ/)).toBeTruthy();

    // Error alert with Retry recovers combos list
    const retryButton = await screen.findByRole("button", { name: "Thử lại" });
    fireEvent.click(retryButton);
    await screen.findByText("Combo Hải Âu");

    // Skip combos clears any selection and moves to Step 2
    fireEvent.click(screen.getByRole("button", { name: "Tăng số lượng Combo Hải Âu" }));
    await waitFor(() => expect(screen.getByLabelText("Số lượng Combo Hải Âu").textContent).toBe("1"));
    fireEvent.click(screen.getByRole("button", { name: "Bỏ qua bắp nước" }));

    await screen.findByRole("heading", { name: "Bước 2: Thông tin khách hàng" });
    expect(screen.getByRole("complementary", { name: "Tóm tắt đơn hàng" }).textContent).toContain("Chưa chọn bắp nước");
  });

  it("uses snake_case cinema_id & starts_at accurately, handles ticket-price errors + retry, and survives inactive combos", async () => {
    let priceRequests = 0;
    const weekdayAndWeekendPrices = [
      ...SAMPLE_PRICES,
      { id: 4, cinema_id: 1, format: "2D", seat_type: "standard", day_type: "weekend", price: 75000 },
      { id: 5, cinema_id: null, format: "2D", seat_type: "standard", day_type: "weekend", price: 80000 },
    ];
    const combosWithInactive = [
      ...SAMPLE_COMBOS,
      { id: 3, name: "Combo ngừng bán", price: 50000, is_active: false },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/combos") {
          return new Response(
            JSON.stringify({ data: combosWithInactive, pagination: { page: 1, total: 3, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (path === "/api/ticket-prices") {
          priceRequests += 1;
          if (priceRequests === 1) {
            return new Response(JSON.stringify({ message: "price error" }), {
              status: 500,
              headers: { "content-type": "application/json" },
            });
          }
          return new Response(
            JSON.stringify({ data: weekdayAndWeekendPrices, pagination: { page: 1, total: 5, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected path: ${path}`);
      }),
    );

    renderBookingRoute({
      pathname: "/booking/99",
      state: {
        step: "summary",
        showtime: {
          id: 99,
          movie_title: "Phim Cuối Tuần",
          cinema_id: 1,
          cinema_name: "Rạp 1",
          room_name: "Phòng 02",
          format: "2D",
          starts_at: "2026-12-19T19:00:00+07:00", // Saturday -> weekend, cinema 1 override = 75.000
        },
        seats: [{ seatId: 10, rowLabel: "B", columnNumber: 4, seatType: "standard", span: 1 }],
        comboSelections: [
          { comboId: 1, quantity: 1 },
          { comboId: 3, quantity: 1 }, // inactive combo should be ignored cleanly
        ],
        customer: {
          fullName: "Nguyễn Thị Bình",
          email: "binh@example.com",
          phone: "0901234567",
        },
      },
    });

    await screen.findByRole("heading", { name: "Bước 3: Tóm tắt đơn đặt vé" });
    // Ticket prices failed on first attempt -> alert shown, confirm button disabled
    const alertBox = await screen.findByRole("alert");
    expect(alertBox.textContent).toContain("Chưa tải được bảng giá vé");
    const confirmBtn = screen.getByRole("button", { name: "Xác nhận đặt vé" });
    expect(confirmBtn.disabled).toBe(true);

    // Retry loads weekend price for cinema 1 (75.000) + active combo 1 (65.000) = 140.000
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Xác nhận đặt vé" }).disabled).toBe(false);
    });
    expect(document.body.textContent).toContain("Cuối tuần");
    expect(document.body.textContent).toContain("75.000");
    expect(document.body.textContent).toContain("140.000");
  });

  it("supports custom onConfirmBooking callback and exposes normalized customer", async () => {
    const onConfirmBooking = vi.fn(async ({ customer, pricing, state }) => ({
      id: 777,
      totalAmount: pricing.totalAmount,
      holdToken: state.holdToken,
      customer,
    }));

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <BookingProvider
            initialState={{
              step: "summary",
              showtime: { id: 12, cinemaId: 1, format: "2D", startsAt: "2026-12-16T19:00:00+07:00" },
              seats: [{ seatId: 1, seatType: "standard" }],
              holdId: 5,
              holdToken: "tok-123",
              customer: { fullName: "Lê Minh", email: "minh@example.com", phone: "090.123.4567" },
            }}
            ticketPrices={SAMPLE_PRICES}
            combos={SAMPLE_COMBOS}
            onConfirmBooking={onConfirmBooking}
          >
            <OrderSummary mode="final" />
          </BookingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đặt vé" }));
    await waitFor(() => expect(onConfirmBooking).toHaveBeenCalledTimes(1));
    expect(onConfirmBooking.mock.calls[0][0].customer.phone).toBe("0901234567");
    expect(onConfirmBooking.mock.calls[0][0].state.holdToken).toBe("tok-123");
    await screen.findByText("Đơn đặt vé đã sẵn sàng xác nhận");
    const banner = screen.getByRole("status");
    expect(banner.textContent).toContain("60.000");
  });

  it("sends POST /api/bookings with X-Hold-Token, handles 409 HOLD_EXPIRED, and requires hold", async () => {
    const redirectSpy = vi.spyOn(bookingNavigation, "redirect").mockImplementation(() => {});
    const bookingRequests = [];
    let attempt = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options = {}) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/combos") {
          return new Response(
            JSON.stringify({ data: SAMPLE_COMBOS, pagination: { page: 1, total: 2, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (path === "/api/ticket-prices") {
          return new Response(
            JSON.stringify({ data: SAMPLE_PRICES, pagination: { page: 1, total: 3, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (path === "/api/bookings" && options.method === "POST") {
          attempt += 1;
          bookingRequests.push({
            headers: Object.fromEntries(new Headers(options.headers).entries()),
            body: JSON.parse(options.body),
          });
          if (attempt === 1) {
            return new Response(
              JSON.stringify({ error: "Seat hold has expired", code: "HOLD_EXPIRED" }),
              { status: 409, headers: { "content-type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              booking: { id: 88, code: "BK88DEMO", status: "pending", total_amount: 125000 },
              seats: [],
              combos: [],
              payment: {
                transaction_id: 880,
                status: "pending",
                amount: 125000,
                checkout_url: "http://localhost:3001/payments/880?token=xyz",
              },
            }),
            { status: 201, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected path: ${path}`);
      }),
    );

    renderBookingRoute({
      pathname: "/booking/12",
      state: {
        step: "summary",
        showtime: {
          id: 12,
          cinemaId: 1,
          format: "2D",
          startsAt: "2026-12-16T19:00:00+07:00",
        },
        holdId: 71,
        holdToken: "secret-hold-71",
        seats: [{ seatId: 1, rowLabel: "A", columnNumber: 1, seatType: "standard", span: 1 }],
        comboSelections: [{ comboId: 1, quantity: 1 }],
        customer: { fullName: "Nguyễn An", email: "an@example.com", phone: "0901234567" },
      },
    });

    await screen.findByRole("heading", { name: "Bước 3: Tóm tắt đơn đặt vé" });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Xác nhận đặt vé" }).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đặt vé" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Thời gian giữ ghế đã hết hạn");
    expect(redirectSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đặt vé" }));
    await waitFor(() => expect(redirectSpy).toHaveBeenCalledWith("http://localhost:3001/payments/880?token=xyz"));
    expect(bookingRequests[1].headers["x-hold-token"]).toBe("secret-hold-71");
    expect(bookingRequests[1].body.hold_id).toBe(71);
    expect(bookingRequests[1].body.combos).toEqual([{ combo_id: 1, quantity: 1 }]);
    const submittedReturnUrl = new URL(bookingRequests[1].body.return_url);
    expect(submittedReturnUrl.pathname).toBe("/booking/result");
    expect(submittedReturnUrl.searchParams.get("showtimeId")).toBe("12");
    expect(JSON.parse(window.sessionStorage.getItem(LAST_BOOKING_STORAGE_KEY))).toEqual({
      code: "BK88DEMO",
      totalAmount: 125000,
      transactionId: 880,
      showtimeId: 12,
    });
    redirectSpy.mockRestore();
  });

  it("hydrates showtime via GET /api/showtimes/:id and snake_case query params, and guards missing hold", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        const path = new URL(String(url), "http://localhost").pathname;
        if (path === "/api/showtimes/55") {
          return new Response(
            JSON.stringify({
              id: 55,
              cinema_id: 1,
              format: "2D",
              starts_at: "2026-12-16T19:00:00+07:00",
              movie_title: "Phim Hydration",
              cinema_name: "Rạp Hydration",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (path === "/api/combos") {
          return new Response(
            JSON.stringify({ data: SAMPLE_COMBOS, pagination: { page: 1, total: 2, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (path === "/api/ticket-prices") {
          return new Response(
            JSON.stringify({ data: SAMPLE_PRICES, pagination: { page: 1, total: 3, totalPages: 1 } }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected path: ${path}`);
      }),
    );

    renderBookingRoute({
      pathname: "/booking/55",
      search: "?hold_id=550&hold_token=tok-550&step=summary",
      state: {
        customer: { fullName: "Khách Test", email: "khach@example.com", phone: "0901234567" },
      },
    });

    await screen.findByText("Phim Hydration");
    expect(document.body.textContent).toContain("Rạp Hydration");

    // When hold_id/hold_token are absent on a fresh route, confirming shows missing-hold alert without calling API.
    cleanup();
    router?.dispose();
    renderBookingRoute({
      pathname: "/booking/55",
      state: {
        step: "summary",
        showtime: { id: 55, cinema_id: 1, format: "2D", starts_at: "2026-12-16T19:00:00+07:00" },
        customer: { fullName: "Khách Test", email: "khach@example.com", phone: "0901234567" },
      },
    });

    await screen.findByRole("heading", { name: "Bước 3: Tóm tắt đơn đặt vé" });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Xác nhận đặt vé" }).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đặt vé" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Bạn chưa giữ ghế cho suất chiếu này");
  });
});
