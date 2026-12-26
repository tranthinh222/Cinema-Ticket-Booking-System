// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AuthProvider } from "@/auth/auth-provider";
import { routes } from "@/app/routes";
import { LAST_BOOKING_STORAGE_KEY } from "@/pages/booking";

let router;

afterEach(() => {
  cleanup();
  router?.dispose();
  window.sessionStorage.clear();
});

function renderResultRoute(entry) {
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

function findHeading(name) {
  return screen.findByRole("heading", { name }, { timeout: 5000 });
}

describe("booking result page (/booking/result)", () => {
  it("renders succeeded state with booking details and lookup/movies links without retry button", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "BK778899", totalAmount: 245000, transactionId: 301, showtimeId: 15 }),
    );

    renderResultRoute("/booking/result?code=BK778899&transactionId=301&status=succeeded&showtimeId=15");

    await findHeading("Thanh toán thành công");
    expect(
      screen.getAllByRole("status").some((el) => el.textContent.includes("Thanh toán thành công")),
    ).toBe(true);
    expect(document.body.textContent).toContain("BK778899");
    expect(document.body.textContent).toContain("#301");
    expect(document.body.textContent).toContain("245.000");

    const lookupLink = screen.getByRole("link", { name: /Tra cứu đặt chỗ/ });
    expect(lookupLink.getAttribute("href")).toBe("/guest-bookings?ma=BK778899");
    const moviesLink = screen.getByRole("link", { name: /Xem phim khác/ });
    expect(moviesLink.getAttribute("href")).toBe("/movies");
    expect(screen.queryByRole("link", { name: /Đặt lại/ })).toBeNull();
  });

  it("renders failed state as alert with showtimeId from query and seat-retry CTA", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "BKFAIL42", totalAmount: 180000, transactionId: 402, showtimeId: 42 }),
    );

    renderResultRoute("/booking/result?transactionId=402&status=failed&showtimeId=42");

    await findHeading("Thanh toán chưa thành công");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("trả về trạng thái trống");

    const retryLink = screen.getByRole("link", { name: /Đặt lại ghế/ });
    expect(retryLink.getAttribute("href")).toBe("/showtimes/42/seats");
    expect(screen.getByRole("link", { name: /Tra cứu đặt chỗ/ }).getAttribute("href")).toBe(
      "/guest-bookings?ma=BKFAIL42",
    );
    expect(screen.getByRole("link", { name: /Xem phim khác/ }).getAttribute("href")).toBe("/movies");
  });

  it("renders failed state and falls back to sessionStorage summary including showtimeId", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "BKFAIL01", totalAmount: 120000, transactionId: 99, showtimeId: 12 }),
    );

    renderResultRoute("/booking/result?status=failed");

    await findHeading("Thanh toán chưa thành công");
    expect(document.body.textContent).toContain("BKFAIL01");
    expect(document.body.textContent).toContain("#99");
    expect(document.body.textContent).toContain("120.000");

    const retryLink = screen.getByRole("link", { name: /Đặt lại ghế/ });
    expect(retryLink.getAttribute("href")).toBe("/showtimes/12/seats");
  });

  it("renders expired state as alert with seat release notice and retry CTA", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "UF3FSF7V", totalAmount: 770000, transactionId: 69, showtimeId: 77 }),
    );

    renderResultRoute("/booking/result?transactionId=69&status=expired&showtimeId=77");

    await findHeading("Giao dịch đã hết hạn");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("ghế đã được giải phóng");
    expect(document.body.textContent).toContain("UF3FSF7V");
    expect(document.body.textContent).toContain("#69");
    expect(document.body.textContent).toContain("770.000");

    const retryLink = screen.getByRole("link", { name: /Đặt lại ghế/ });
    expect(retryLink.getAttribute("href")).toBe("/showtimes/77/seats");
  });

  it("renders fallback retry link to /movies without duplicate movies link when showtimeId is absent", async () => {
    renderResultRoute("/booking/result?transactionId=501&status=expired");

    await findHeading("Giao dịch đã hết hạn");
    const retryLink = screen.getByRole("link", { name: /Đặt lại vé/ });
    expect(retryLink.getAttribute("href")).toBe("/movies");
    expect(screen.getByRole("link", { name: /Tra cứu đặt chỗ/ }).getAttribute("href")).toBe("/guest-bookings");
    expect(screen.queryByRole("link", { name: /Xem phim khác/ })).toBeNull();
  });

  it("renders allowlisted reason codes and ignores arbitrary custom error text on failed/expired states", async () => {
    renderResultRoute("/booking/result?status=failed&reason=payment_failed");
    await findHeading("Thanh toán chưa thành công");
    expect(screen.getByRole("alert").textContent).toContain(
      "Chi tiết: Cổng thanh toán từ chối hoặc không thể hoàn tất giao dịch.",
    );

    cleanup();
    router?.dispose();

    renderResultRoute("/booking/result?status=expired&reason=hold_expired");
    await findHeading("Giao dịch đã hết hạn");
    expect(screen.getByRole("alert").textContent).toContain(
      "Chi tiết: Thời gian giữ ghế của bạn đã hết hạn.",
    );

    cleanup();
    router?.dispose();

    renderResultRoute("/booking/result?status=failed&error=Chuyen%20khoan%20vao%20STK%20lua%20dao");
    await findHeading("Thanh toán chưa thành công");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toContain("Chi tiết:");
    expect(alert.textContent).not.toContain("lua dao");
  });

  it("renders em-dash instead of 0 VND when sessionStorage totalAmount is null", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "BKNULL99", totalAmount: null, transactionId: 808, showtimeId: 12 }),
    );

    renderResultRoute("/booking/result?transactionId=808&status=failed&showtimeId=12");

    await findHeading("Thanh toán chưa thành công");
    expect(document.body.textContent).toContain("BKNULL99");
    expect(document.body.textContent).not.toMatch(/0\s*₫/);
    expect(document.body.textContent).toContain("—");
  });

  it("ignores stale sessionStorage summary when query transactionId does not match", async () => {
    window.sessionStorage.setItem(
      LAST_BOOKING_STORAGE_KEY,
      JSON.stringify({ code: "OLD12345", totalAmount: 99000, transactionId: 301, showtimeId: 5 }),
    );

    renderResultRoute("/booking/result?transactionId=999&status=failed");

    await findHeading("Thanh toán chưa thành công");
    expect(document.body.textContent).toContain("#999");
    expect(document.body.textContent).toContain("Đang cập nhật");
    expect(document.body.textContent).not.toContain("OLD12345");
    expect(document.body.textContent).not.toContain("99.000");

    const retryLink = screen.getByRole("link", { name: /Đặt lại vé/ });
    expect(retryLink.getAttribute("href")).toBe("/movies");
    expect(screen.queryByRole("link", { name: /Đặt lại ghế/ })).toBeNull();
  });

  it("falls back to pending status when status param is missing or unknown", async () => {
    renderResultRoute("/booking/result");
    await findHeading("Đang xử lý kết quả thanh toán");
    expect(
      screen.getAllByRole("status").some((el) => el.textContent.includes("Đang xử lý kết quả thanh toán")),
    ).toBe(true);

    cleanup();
    router?.dispose();

    renderResultRoute("/booking/result?status=unknown");
    await findHeading("Đang xử lý kết quả thanh toán");
    expect(
      screen.getAllByRole("status").some((el) => el.textContent.includes("Đang xử lý kết quả thanh toán")),
    ).toBe(true);
  });
});
