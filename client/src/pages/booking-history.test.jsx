// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { routes } from "@/app/routes";
import { AuthProvider } from "@/auth/auth-provider";

const historyPath = "/api/bookings/mine";
const booking = {
  code: "BOOK-HISTORY",
  status: "confirmed",
  created_at: "2026-12-15T10:00:00.000Z",
  total_amount: 195000,
  showtime: {
    cinema_name: "Rạp Sao Mai", room_name: "Phòng 1", movie_title: "Phim thử",
    starts_at: "2026-12-20T12:30:00.000Z", format: "2D",
  },
  seats: [{ label: "A1", seat_type: "vip" }],
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json" },
});
const result = (data, page = 1, total = data.length, totalPages = total ? 1 : 0) =>
  json({ data, pagination: { page, limit: 10, offset: (page - 1) * 10, total, totalPages } });

let router;
let queryClient;
let reply;
let role;
let historyRequests;
let cancelReply;

beforeEach(() => {
  role = "customer";
  historyRequests = [];
  reply = () => result([booking]);
  cancelReply = null;
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async (input, options) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/auth/login") {
      return json({ access_token: "fixture-session", expires_in: 900, user: {
        id: 10, email: "test@example.invalid", full_name: "Khách thử", role,
      } });
    }
    if (url.pathname === "/api/auth/refresh") return json({ code: "INVALID_REFRESH_TOKEN" }, 401);
    if (url.pathname === historyPath) {
      historyRequests.push({ url, options });
      return reply(url);
    }
    if (url.pathname === `${historyPath}/BOOK-HISTORY/cancel` && cancelReply) return cancelReply(options);
    throw new Error("Unexpected request " + url.pathname);
  }));
});

afterEach(() => {
  cleanup();
  router?.dispose();
  vi.unstubAllGlobals();
});

function open(path = "/booking-history") {
  router = createMemoryRouter(routes, { initialEntries: [path] });
  queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider><RouterProvider router={router} /></AuthProvider>
    </QueryClientProvider>,
  );
}

async function signIn() {
  await screen.findByRole("heading", { name: "Đăng nhập" });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "test@example.invalid" } });
  fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "fixture-input" } });
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập", exact: true }));
}

it("preserves the destination through sign-in, then sends the session and shows the empty state", async () => {
  reply = () => result([]);
  open();
  await screen.findByRole("heading", { name: "Đăng nhập" });
  expect(historyRequests).toHaveLength(0);
  await signIn();
  await screen.findByText("Bạn chưa có lượt đặt vé nào.");
  expect(router.state.location.pathname).toBe("/booking-history");
  expect(screen.getByRole("link", { name: "Khám phá phim" }).getAttribute("href")).toBe("/movies");
  expect(historyRequests[0].options.headers.get("Authorization")).toBe("Bearer fixture-session");
});

it("shows a completed demo refund as refunded in booking history", async () => {
  reply = () => result([{ ...booking, status: "cancelled", refund_amount: 195000, refund_percent: 100,
    refunded_at: "2026-12-16T10:00:00.000Z", refund_simulated: true }]);
  open();
  await signIn();
  expect(await screen.findByText(/Đã hoàn tiền 195\.000.*\(100%\)/)).toBeTruthy();
});

it("uses the API page, shows loading and keeps private data out of the cache after sign-out", async () => {
  let resolvePage;
  reply = (url) => url.searchParams.get("page") === "2"
    ? new Promise((resolve) => { resolvePage = resolve; })
    : result([booking], 1, 11, 2);
  open();
  await signIn();
  await screen.findByText("A1 (VIP)");
  expect(screen.getByText("20/12/2026, 19:30")).toBeTruthy();
  expect(screen.getByText(/195\.000/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
  await screen.findByText("Đang tải lịch sử đặt vé…");
  await waitFor(() => expect(historyRequests).toHaveLength(2));
  expect(Object.fromEntries(historyRequests[1].url.searchParams)).toEqual({ page: "2", limit: "10" });
  await act(async () => resolvePage(result([{ ...booking, code: "HISTORY-PAGE-2" }], 2, 11, 2)));
  await screen.findByText("HISTORY-PAGE-2");
  expect(screen.queryByText(booking.code)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tài khoản của Khách thử" }));
  fireEvent.click(screen.getByRole("button", { name: "Đăng xuất" }));
  await screen.findByRole("heading", { name: "Đăng nhập" });
  expect(screen.queryByText("HISTORY-PAGE-2")).toBeNull();
  expect(queryClient.getQueriesData({ queryKey: ["customer-booking-history"] }).every(([, data]) => data === undefined)).toBe(true);
});

it("allows retry after a server error without exposing the response body", async () => {
  reply = vi.fn().mockReturnValueOnce(json({ error: "private error detail" }, 500)).mockImplementation(() => result([booking]));
  open();
  await signIn();
  expect((await screen.findByRole("alert")).textContent).toBe("Không thể tải lịch sử đặt vé.");
  expect(screen.queryByText("private error detail")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  await screen.findByText(booking.code);
  expect(reply).toHaveBeenCalledTimes(2);
});

it("returns to sign-in when the Core API says the session expired", async () => {
  reply = () => json({ code: "TOKEN_EXPIRED" }, 401);
  open();
  await signIn();
  await screen.findByText("Phiên đã hết hạn. Vui lòng đăng nhập lại.");
  expect(router.state.location.state.from).toBe("/booking-history");
  expect(historyRequests).toHaveLength(1);
});

it("blocks a non-customer role without loading history", async () => {
  role = "manager";
  open();
  await signIn();
  await screen.findByRole("heading", { name: "Bạn không có quyền truy cập trang này" });
  expect(screen.getAllByRole("main")).toHaveLength(1);
  expect(screen.queryByRole("link", { name: "Lịch sử đặt vé" })).toBeNull();
  expect(historyRequests).toHaveLength(0);
});

it("confirms the refund quote and refreshes history after account cancellation", async () => {
  const startsAt = new Date(Date.now() + 48 * 3_600_000).toISOString();
  const active = { ...booking, showtime: { ...booking.showtime, starts_at: startsAt },
    cancellation: { eligible: true, refundPercent: 100, refundAmount: 195000,
      fullRefundDeadline: new Date(new Date(startsAt).getTime() - 24 * 3_600_000).toISOString(),
      deadline: new Date(new Date(startsAt).getTime() - 3 * 3_600_000).toISOString() } };
  let current = active;
  reply = () => result([current]);
  cancelReply = (options) => {
    expect(options.method).toBe("POST");
    current = { ...active, status: "cancelled", refund_amount: 195000, refund_percent: 100, cancellation: { ...active.cancellation, eligible: false } };
    return json({ status: "cancelled", refundAmount: 195000, refundPercent: 100, refundedAt: new Date().toISOString() });
  };
  open();
  await signIn();
  await screen.findByText(booking.code);
  fireEvent.click(screen.getByRole("button", { name: "Hủy vé" }));
  await screen.findByText(/Số tiền hoàn dự kiến/);
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy" }));
  await screen.findByText(/Đã hủy · Đã hoàn 195\.000/);
  await waitFor(() => expect(historyRequests.length).toBeGreaterThan(1));
});

it("shows the SePay refund limitation without marking the booking cancelled", async () => {
  const startsAt = new Date(Date.now() + 48 * 3_600_000).toISOString();
  const active = { ...booking, showtime: { ...booking.showtime, starts_at: startsAt },
    cancellation: { eligible: true, refundPercent: 100, refundAmount: 195000 } };
  reply = () => result([active]);
  cancelReply = () => json({ error: "private detail", code: "REFUND_UNAVAILABLE" }, 409);
  open();
  await signIn();
  await screen.findByText(booking.code);
  fireEvent.click(screen.getByRole("button", { name: "Hủy vé" }));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Vé chưa bị hủy/);
  expect(screen.getByText("Đã xác nhận")).toBeTruthy();
  expect(screen.queryByText("private detail")).toBeNull();
});

it("shows a pending manual refund after cancellation", async () => {
  const startsAt = new Date(Date.now() + 48 * 3_600_000).toISOString();
  const active = { ...booking, showtime: { ...booking.showtime, starts_at: startsAt },
    cancellation: { eligible: true, refundPercent: 100, refundAmount: 195000 } };
  let current = active;
  reply = () => result([current]);
  cancelReply = () => {
    current = { ...active, status: "cancelled", refund_amount: 195000, refund_percent: 100, refunded_at: null,
      cancellation: { ...active.cancellation, eligible: false } };
    return json({ status: "cancelled", refundAmount: 195000, refundPercent: 100, refundedAt: null });
  };
  open();
  await signIn();
  await screen.findByText(booking.code);
  fireEvent.click(screen.getByRole("button", { name: "Hủy vé" }));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy" }));
  expect(await screen.findByText(/đang chờ rạp xử lý thủ công/)).toBeTruthy();
  expect(await screen.findByText(/Chờ rạp hoàn thủ công/)).toBeTruthy();
});
